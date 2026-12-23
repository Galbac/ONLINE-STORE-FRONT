"use client";

import { Pagination, useListPagination, useListRequest } from "@/shared/ui/pagination";
import { useCallback, useState, useTransition } from "react";
import { useVisibleRefresh } from "@/shared/lib/hooks";
import Link from "next/link";
import { CheckCircle2, Play, Printer } from "lucide-react";
import { adminApiClient, getStoredAdminAccessToken, getAdminErrorMessage } from "@/shared/api";
import { ROUTES } from "@/shared/config";
import { toPriceFormat } from "@/shared/lib/format";
import { formatPhoneMask } from "@/shared/lib/format/phone";
import { Button } from "@/shared/ui";

interface AssemblyOrderItem {
  id: number;
  order_number: string;
  status: string;
  customer_name: string;
  customer_phone: string;
  final_price: string | number;
  created_at: string;
}

export interface ListResult { items: AssemblyOrderItem[]; pages: number }

export default function AdminAssemblyView({ initialData }: { initialData: ListResult | null }) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [orders, setOrders] = useState<AssemblyOrderItem[] | null>(initialData?.items ?? null);
  const { page, setPage, limit, changeLimit } = useListPagination();
  const [pages, setPages] = useState(initialData?.pages ?? 0);
  const [isLoading, setIsLoading] = useState(!initialData);
  const [isPending, startTransition] = useTransition();

  const loadOrders = useCallback(async (signal?: AbortSignal, background = false) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    if (!background) {
      setIsLoading(true);
      setErrorMessage(null);
    }
    try {
      const data = await adminApiClient.get<ListResult>("/api/admin/orders/assembly", { page, limit }, {
        Authorization: `Bearer ${token}`,
      }, signal);
      if (!signal?.aborted && token === getStoredAdminAccessToken()) {
        setPages(data.pages);
        if (page > Math.max(1, data.pages)) setPage(Math.max(1, data.pages));
        else setOrders(data.items);
      }
    } catch (error: unknown) {
      if (signal?.aborted) return;
      if (background) throw error;
      setOrders([]);
      setErrorMessage(getAdminErrorMessage(error, "Не удалось загрузить очередь заказов."));
    } finally {
      if (!background && !signal?.aborted) setIsLoading(false);
    }
  }, [page, limit, setPage]);

  useListRequest(loadOrders, !!initialData);

  const refreshFailed = useVisibleRefresh((signal) => loadOrders(signal, true), !isPending && !isLoading && !errorMessage, 15_000, "staff-orders");

  const handleStart = (orderId: number) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    setErrorMessage(null);
    startTransition(async () => {
      try {
        await adminApiClient.post(`/api/admin/orders/${orderId}/start-assembly`, {}, {
          Authorization: `Bearer ${token}`,
        });
        await loadOrders();
      } catch (error: unknown) {
        setErrorMessage(getAdminErrorMessage(error, "Не удалось изменить статус заказа."));
      }
    });
  };

  const handleComplete = (orderId: number) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    setErrorMessage(null);
    startTransition(async () => {
      try {
        await adminApiClient.post(`/api/admin/orders/${orderId}/complete-assembly`, {}, {
          Authorization: `Bearer ${token}`,
        });
        await loadOrders();
      } catch (error: unknown) {
        setErrorMessage(getAdminErrorMessage(error, "Не удалось изменить статус заказа."));
      }
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Сборка заказов (Склад / Даркстор)</h1>
          <p className="text-xs text-slate-500">Очередь заказов, ожидающих комплектации товаров</p>
        </div>
        {!errorMessage && (
          <Button variant="secondary" disabled={isLoading || isPending} onClick={() => void loadOrders()}>
            Обновить очередь
          </Button>
        )}
      </div>
      {refreshFailed && !errorMessage && <p role="status" className="text-sm text-amber-800">Не удалось обновить очередь. Повторим автоматически.</p>}

      {errorMessage ? <div role="alert" className="space-y-3 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
        <p>{errorMessage}</p>
        <Button variant="secondary" disabled={isLoading || isPending} onClick={() => void loadOrders()}>Повторить загрузку</Button>
      </div> : null}
      {isLoading ? <p role="status" className="sr-only">Загрузка очереди…</p> : null}

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs divide-y divide-slate-100">
        {orders?.length ? (
          orders.map((o) => (
            <article key={o.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-3">
                  <span className="text-base font-extrabold text-slate-900">№{o.order_number}</span>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                      o.status === "assembling"
                        ? "bg-amber-50 text-amber-700"
                        : "bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    {o.status === "assembling" ? "В процессе сборки" : "Ожидает сборщика"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 mt-1">
                  <span>Клиент: {o.customer_name}</span>
                  {o.customer_phone ? <span>Тел: {formatPhoneMask(o.customer_phone)}</span> : null}
                  <span>Сумма: {toPriceFormat(o.final_price)}</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Link
                  prefetch={false}
                  href={ROUTES.ADMIN_ORDER_PRINT(o.id)}
                  target="_blank"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Printer size={14} /> Печать листа
                </Link>

                {o.status !== "assembling" ? (
                  <Button
                    onClick={() => handleStart(o.id)}
                    disabled={isPending || isLoading}
                    className="h-9 px-4 text-xs gap-1.5"
                  >
                    <Play size={13} /> Начать сборку
                  </Button>
                ) : (
                  <Button
                    onClick={() => handleComplete(o.id)}
                    disabled={isPending || isLoading}
                    className="h-9 px-4 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700"
                  >
                    <CheckCircle2 size={14} /> Собрано
                  </Button>
                )}
              </div>
            </article>
          ))
        ) : isLoading && !orders ? null : (
          <div className="py-12 text-center text-xs text-slate-400">
            {errorMessage ? "Данные очереди недоступны" : "Все заказы собраны!"}
          </div>
        )}
      </div>
      <Pagination page={page} pages={pages} limit={limit} onLimitChange={changeLimit} onPageChange={setPage} disabled={isLoading || isPending} />
    </div>
  );
}
