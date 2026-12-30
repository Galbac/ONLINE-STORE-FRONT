"use client";

import { requestAssemblyWeights } from "@/features/weigh-order";
import { Thumbnail } from "@/shared/ui/thumbnail/Thumbnail";
import { OrderSchedule, QueueSearch } from "../QueueSearch";

import { Pagination, useListPagination, useListRequest } from "@/shared/ui/pagination";
import { useCallback, useState, useTransition } from "react";
import { safeSessionStorage } from "@/shared/lib/safe-storage";
import { useVisibleRefresh } from "@/shared/lib/hooks";
import Link from "next/link";
import { CheckCircle2, Play, Printer, RefreshCw } from "lucide-react";
import { API_ENDPOINTS, adminApiClient, getStoredAdminAccessToken, getAdminErrorMessage } from "@/shared/api";
import { ROUTES } from "@/shared/config";
import { formatUnit, toPriceFormat } from "@/shared/lib/format";
import { formatPhoneMask } from "@/shared/lib/format/phone";
import { Button } from "@/shared/ui";

const pickingKey = (orderId: number) => `picking.${orderId}`;

interface AssemblyOrderItem {
  id: number;
  order_number: string;
  status: string;
  customer_name: string;
  customer_phone: string;
  final_price: string | number;
  payment_method?: string | null;
  payment_status?: string | null;
  created_at: string;
  delivery_type: string;
  items_count?: number | null;
  delivery_date?: string | null;
  delivery_time_slot_label?: string | null;
}

export interface ListResult { items: AssemblyOrderItem[]; pages: number; total: number }

export default function AdminAssemblyView({ initialData, orderId }: { initialData: ListResult | null; orderId: number | undefined }) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [orders, setOrders] = useState<AssemblyOrderItem[] | null>(initialData?.items ?? null);
  const { page, setPage, limit, changeLimit, searchParams } = useListPagination();
  const [query, setQuery] = useState(() => orderId ? "" : (searchParams.get("q") ?? "").trim().slice(0, 100));
  const q = query.trim();
  const [total, setTotal] = useState(initialData?.total);
  const [pages, setPages] = useState(initialData?.pages ?? 0);
  const [isLoading, setIsLoading] = useState(!initialData);
  const [isPending, startTransition] = useTransition();

  const search = (value: string) => {
    setQuery(value);
    if (q === value.trim()) return;
    setPage(1, { q: value.trim() });
    setIsLoading(true);
  };

  const loadOrders = useCallback(async (signal?: AbortSignal, background = false) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    if (!background) {
      setIsLoading(true);
      setErrorMessage(null);
    }
    try {
      const data = await adminApiClient.get<ListResult>("/api/admin/orders/assembly", { page, limit, order_id: orderId, q: q || undefined }, {
        Authorization: `Bearer ${token}`,
      }, signal);
      if (!signal?.aborted && token === getStoredAdminAccessToken()) {
        setTotal(data.total);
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
  }, [page, limit, setPage, orderId, q]);

  useListRequest(loadOrders, !!initialData, q ? 260 : 0);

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

  const handleComplete = (order: AssemblyOrderItem) => {
    const orderId = order.id;
    const token = getStoredAdminAccessToken();
    if (!token) return;
    setErrorMessage(null);
    startTransition(async () => {
      try {
        const body = await requestAssemblyWeights(order, token);
        if (!body) return;
        await adminApiClient.post(`/api/admin/orders/${orderId}/complete-assembly`, body, {
          Authorization: `Bearer ${token}`,
        });
        safeSessionStorage.removeItem(pickingKey(orderId));
        await loadOrders();
      } catch (error: unknown) {
        setErrorMessage(getAdminErrorMessage(error, "Не удалось изменить статус заказа."));
      }
    });
  };

  return (
    <div className="shift-list space-y-4">
      <div className="shift-list-head flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Сборка заказов</h1>
            {total != null && !errorMessage && <span className="shift-count" role="status" aria-label={`Заказов в очереди ${total}`}>{total}</span>}
          </div>
          <p className="mt-1 hidden text-sm text-text-secondary lg:block">Отмечайте товары при сборке. Статус меняется отдельной кнопкой.</p>
        </div>
        {!errorMessage && (
          <Button variant="secondary" disabled={isLoading || isPending} onClick={() => void loadOrders()}>
            <RefreshCw className="lg:hidden" size={19} aria-hidden="true" />
            <span className="max-lg:sr-only">Обновить очередь</span>
          </Button>
        )}
      </div>
      {!orderId && <QueueSearch value={query} onChange={search} disabled={isPending} />}
      {orderId && <Link className="text-accent-primary inline-flex min-h-11 items-center text-sm font-semibold" href={ROUTES.ADMIN_ORDERS_ASSEMBLY}>Показать всю очередь</Link>}
      {refreshFailed && !errorMessage && <p role="status" className="text-sm text-amber-800">Не удалось обновить очередь. Повторим автоматически.</p>}

      {errorMessage ? <div role="alert" className="space-y-3 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
        <p>{errorMessage}</p>
        <Button variant="secondary" disabled={isLoading || isPending} onClick={() => void loadOrders()}>Повторить загрузку</Button>
      </div> : null}
      {isLoading ? <p role="status" className="sr-only">Загрузка очереди…</p> : null}

      <div className="shift-queue" aria-busy={isLoading || isPending}>
        {orders?.length ? (
          orders.map((o) => (
            <article key={o.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-4 sm:p-5">
              <div className="min-w-0 flex-auto [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 text-base font-extrabold text-slate-900">№{o.order_number}</span>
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
                <OrderSchedule order={o} />
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-text-secondary">
                  <span>{o.customer_name}</span>
                  {o.customer_phone ? <span>Тел: {formatPhoneMask(o.customer_phone)}</span> : null}
                  <b className="text-text-primary">{toPriceFormat(o.final_price)}</b>
                </div>
              </div>

              <PickingList orderId={o.id} />
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  prefetch={false}
                  href={ROUTES.ADMIN_ORDER_PRINT(o.id)}
                  target="_blank"
                  className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Printer size={14} /> Печать листа
                </Link>

                {o.status !== "assembling" ? (
                  <Button
                    onClick={() => handleStart(o.id)}
                    disabled={isPending || isLoading}
                    className="h-11 px-4 text-sm gap-1.5"
                  >
                    <Play size={13} /> Начать сборку
                  </Button>
                ) : (
                  <Button
                    onClick={() => handleComplete(o)}
                    disabled={isPending || isLoading}
                    className="h-11 px-4 text-sm gap-1.5 bg-emerald-600 hover:bg-emerald-700"
                  >
                    <CheckCircle2 size={14} /> Собрано
                  </Button>
                )}
              </div>
            </article>
          ))
        ) : isLoading && !orders ? null : (
          <div className="py-12 text-center text-sm text-text-secondary" role="status">
            {errorMessage ? "Данные очереди недоступны" : orderId ? "Заказ больше не в вашей очереди." : q ? "Таких заказов нет. Проверьте номер или имя." : "Все заказы собраны!"}
          </div>
        )}
      </div>
      {!orderId && <Pagination page={page} pages={pages} limit={limit} onLimitChange={changeLimit} onPageChange={setPage} disabled={isLoading || isPending} />}
    </div>
  );
}

interface PickingItem {
  name: string;
  article?: string | null;
  preview_image_url?: string | null;
  quantity: string;
  unit: string;
  comment?: string | null;
}

function PickingList({ orderId }: { orderId: number }) {
  const [items, setItems] = useState<PickingItem[] | null>(null);
  const [revision, setRevision] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    const token = getStoredAdminAccessToken();
    if (!token || loading || items) return;
    setLoading(true);
    setError("");
    try {
      const result = await adminApiClient.get<{ items: PickingItem[]; picking_revision?: string | null }>(
        API_ENDPOINTS.ADMIN.ORDER_PRINT(orderId), { format: "json" }, { Authorization: `Bearer ${token}` },
      );
      if (token !== getStoredAdminAccessToken()) return;
      setItems(result.items);
      const version = result.picking_revision;
      if (version) {
        setRevision(version);
        const [saved, bits] = (safeSessionStorage.getItem(pickingKey(orderId)) ?? "").split(":");
        if (saved === version && bits?.length === result.items.length && /^[01]+$/.test(bits)) {
          setChecked(new Set(result.items.flatMap((_, index) => bits[index] === "1" ? [index] : [])));
        }
      }
    } catch (cause) {
      setError(getAdminErrorMessage(cause, "Не удалось получить состав заказа."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <details className="w-full rounded-xl bg-bg-secondary px-3 lg:order-last"
      onToggle={event => { if (event.currentTarget.open) void load(); }}>
      <summary className="cursor-pointer py-3 text-sm font-bold text-accent-primary">
        Проверить товары {items && `· ${checked.size} из ${items.length}`}
      </summary>
      {loading && <p role="status">Загрузка…</p>}
      {error && <p role="alert">{error} <button type="button" className="py-3 font-bold" onClick={load}>Повторить</button></p>}
      {items?.map((item, index) => (
        <label key={index} className="flex min-h-14 cursor-pointer items-center gap-3 border-t border-border py-3 text-sm">
          <input type="checkbox" className="size-5 shrink-0 accent-accent-primary" checked={checked.has(index)}
            onChange={event => {
              const next = new Set(checked);
              if (event.target.checked) next.add(index);
              else next.delete(index);
              setChecked(next);
              if (!revision) return;
              const key = pickingKey(orderId);
              if (!next.size) safeSessionStorage.removeItem(key);
              else {
                const bits = items.map((_, i) => next.has(i) ? "1" : "0").join("");
                safeSessionStorage.setItem(key, `${revision}:${bits}`);
              }
            }} />
          {item.preview_image_url && (
            <span className="size-11 shrink-0 overflow-hidden rounded-xl bg-white">
              <Thumbnail src={item.preview_image_url} size={44} fit="contain">{null}</Thumbnail>
            </span>
          )}
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <span className={checked.has(index) ? "text-text-muted line-through" : ""}>{item.name}</span>
            {item.article && <span className="mt-1 block text-xs font-medium text-text-secondary">Арт. {item.article}</span>}
            {item.comment && <small className="block">{item.comment}</small>}
          </span>
          <b>{Number(item.quantity).toLocaleString("ru-RU")} {formatUnit(item.unit)}</b>
        </label>
      ))}
      {items && <p className="pb-3 text-xs text-text-muted">{revision ? "Отметки сохраняются для вас в этой вкладке." : "Отметки видны только вам, пока открыт заказ."}</p>}
    </details>
  );
}
