"use client";

import { DeliveryPointLink } from "@/features/address-search";

import { Pagination, useListPagination, useListRequest } from "@/shared/ui/pagination";
import { useCallback, useState, useTransition } from "react";
import { useVisibleRefresh } from "@/shared/lib/hooks";
import { Check, Phone, Truck } from "lucide-react";
import { adminApiClient, getStoredAdminAccessToken, getAdminErrorMessage } from "@/shared/api";
import { formatPaymentStatus, toPriceFormat } from "@/shared/lib/format";
import { formatPhoneMask } from "@/shared/lib/format/phone";
import { Button } from "@/shared/ui";

interface CourierOrderItem {
  id: number;
  order_number: string;
  status: string;
  customer_name: string;
  customer_phone: string;
  final_price: string | number;
  created_at: string;
  payment_status?: string | null;
  address?: {
    has_photo?: boolean;
    latitude?: number | null; longitude?: number | null;
    city: string; street: string; house: string;
    building?: string | null; apartment?: string | null; entrance?: string | null;
    floor?: string | null; intercom?: string | null; comment?: string | null;
  } | null;
  comment?: string | null;
  leave_at_door?: boolean;
  dont_ring_doorbell?: boolean;
}

export interface ListResult { items: CourierOrderItem[]; pages: number }

function AddressActions({ order }: { order: CourierOrderItem }) {
  const [photo, setPhoto] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [reported, setReported] = useState(false);
  const action = async (report: boolean) => {
    if (busy || (report && !window.confirm("Сообщить об ошибке и отправить адрес на повторную проверку?"))) return;
    setBusy(true);
    setMessage("");
    const url = "/api/admin/orders/" + order.id;
    const headers = { Authorization: "Bearer " + getStoredAdminAccessToken() };
    try {
      if (report) {
        await adminApiClient.post(url + "/report-address", {}, headers);
        setReported(true);
      } else {
        const result = await adminApiClient.get<{ jpeg: string }>(url + "/entrance-photo", {}, headers);
        setPhoto("data:image/jpeg;base64," + result.jpeg);
      }
    } catch (error) {
      setMessage(getAdminErrorMessage(error, "Не удалось выполнить действие"));
    } finally {
      setBusy(false);
    }
  };
  return <div className="mt-2 flex flex-wrap gap-3 text-xs font-semibold">
    {order.address?.has_photo && <button type="button" disabled={busy} className="text-accent-primary"
      onClick={() => photo ? setPhoto("") : void action(false)}>{photo ? "Скрыть фото" : "Фото подъезда"}</button>}
    <button type="button" disabled={busy || reported} className="text-amber-800" onClick={() => void action(true)}>
      {reported ? "Адрес отправлен на проверку" : "Ошибка в адресе"}</button>
    {message && <p className="text-rose-700" role="alert">{message}</p>}
    {photo && <div role="img" aria-label="Фото подъезда"
      className="h-64 w-full rounded-xl bg-contain bg-center bg-no-repeat" style={{ backgroundImage: "url(" + photo + ")" }} />}
  </div>;
}

export default function AdminCourierView({ initialData }: { initialData: ListResult | null }) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [orders, setOrders] = useState<CourierOrderItem[] | null>(initialData?.items ?? null);
  const { page, setPage, limit, changeLimit } = useListPagination();
  const [pages, setPages] = useState(initialData?.pages ?? 0);
  const [isLoading, setIsLoading] = useState(!initialData);
  const [isPending, startTransition] = useTransition();

  const loadQueue = useCallback(async (signal?: AbortSignal, background = false) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    if (!background) {
      setIsLoading(true);
      setErrorMessage(null);
    }
    try {
      const data = await adminApiClient.get<ListResult>("/api/admin/orders/courier/queue", { page, limit }, {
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

  useListRequest(loadQueue, !!initialData);

  const refreshFailed = useVisibleRefresh((signal) => loadQueue(signal, true), !isPending && !isLoading && !errorMessage, 15_000, "staff-orders");

  const handleTake = (orderId: number) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    setErrorMessage(null);
    startTransition(async () => {
      try {
        await adminApiClient.post(`/api/admin/orders/${orderId}/take-delivery`, {}, {
          Authorization: `Bearer ${token}`,
        });
        await loadQueue();
      } catch (error: unknown) {
        setErrorMessage(getAdminErrorMessage(error, "Не удалось изменить статус заказа."));
      }
    });
  };

  const handleDelivered = (orderId: number) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    setErrorMessage(null);
    startTransition(async () => {
      try {
        await adminApiClient.post(`/api/admin/orders/${orderId}/mark-delivered`, {}, {
          Authorization: `Bearer ${token}`,
        });
        await loadQueue();
      } catch (error: unknown) {
        setErrorMessage(getAdminErrorMessage(error, "Не удалось изменить статус заказа."));
      }
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Доставка заказов (Маршрутный лист курьера)</h1>
          <p className="text-xs text-slate-500">Заказы, готовые к погрузке и доставке покупателям</p>
        </div>
        {!errorMessage && (
          <Button variant="secondary" disabled={isLoading || isPending} onClick={() => void loadQueue()}>
            Обновить очередь
          </Button>
        )}
      </div>
      {refreshFailed && !errorMessage && <p role="status" className="text-sm text-amber-800">Не удалось обновить очередь. Повторим автоматически.</p>}

      {errorMessage ? <div role="alert" className="space-y-3 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
        <p>{errorMessage}</p>
        <Button variant="secondary" disabled={isLoading || isPending} onClick={() => void loadQueue()}>Повторить загрузку</Button>
      </div> : null}
      {isLoading ? <p role="status" className="sr-only">Загрузка очереди…</p> : null}

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs divide-y divide-slate-100">
        {orders?.length ? (
          orders.map((o) => (
            <article key={o.id} className="flex flex-col items-stretch gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1 break-words">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="max-w-full break-all text-base font-extrabold text-slate-900">№{o.order_number}</span>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                      ["in_delivery", "delivering"].includes(o.status)
                        ? "bg-sky-50 text-sky-700"
                        : "bg-amber-50 text-amber-700"
                    }`}
                  >
                    {["in_delivery", "delivering"].includes(o.status) ? "В пути к клиенту" : "Готов к доставке"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 mt-1">
                  <span>{o.customer_name}</span>
                  <a href={`tel:${o.customer_phone}`} className="flex items-center gap-1 font-bold text-slate-700 hover:text-emerald-700">
                    <Phone size={12} /> {formatPhoneMask(o.customer_phone)}
                  </a>
                  <span>Сумма заказа: {toPriceFormat(o.final_price)}</span>
                  <span>Оплата: {formatPaymentStatus(o.payment_status)}</span>
                </div>
                <p className="mt-3 text-sm font-semibold">Адрес: {o.address ? [o.address.city, o.address.street, `д. ${o.address.house}`, o.address.building && `корп. ${o.address.building}`, o.address.apartment && `кв. ${o.address.apartment}`].filter(Boolean).join(", ") : "не указан"}</p>
                {o.address && <AddressActions key={o.id} order={o} />}
                {o.address && <DeliveryPointLink {...o.address} />}
                {o.address ? <p className="mt-1 text-xs text-slate-600">{[o.address.entrance && `Подъезд ${o.address.entrance}`, o.address.floor && `этаж ${o.address.floor}`, o.address.intercom && `домофон ${o.address.intercom}`, o.address.comment].filter(Boolean).join(" · ")}</p> : null}
                {o.comment ? <p className="mt-1 text-xs text-slate-600">Комментарий: {o.comment}</p> : null}
                {o.leave_at_door ? <p className="mt-1 text-xs font-semibold">Оставить у двери</p> : null}
                {o.dont_ring_doorbell ? <p className="mt-1 text-xs font-semibold">Не звонить в дверь</p> : null}
              </div>

              <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
                {!["in_delivery", "delivering"].includes(o.status) ? (
                  <Button
                    onClick={() => handleTake(o.id)}
                    disabled={isPending || isLoading}
                    className="h-11 w-full gap-1.5 px-4 text-xs sm:h-9 sm:w-auto"
                  >
                    <Truck size={14} /> Забрать заказ
                  </Button>
                ) : (
                  <Button
                    onClick={() => handleDelivered(o.id)}
                    disabled={isPending || isLoading}
                    className="h-11 w-full gap-1.5 bg-emerald-600 px-4 text-xs hover:bg-emerald-700 sm:h-9 sm:w-auto"
                  >
                    <Check size={14} /> Вручено покупателю
                  </Button>
                )}
              </div>
            </article>
          ))
        ) : isLoading && !orders ? null : (
          <div className="py-12 text-center text-xs text-slate-400">
            {errorMessage ? "Данные очереди недоступны" : "Все заказы доставлены!"}
          </div>
        )}
      </div>
      <Pagination page={page} pages={pages} limit={limit} onLimitChange={changeLimit} onPageChange={setPage} disabled={isLoading || isPending} />
    </div>
  );
}
