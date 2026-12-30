"use client";

import { OrderSchedule, QueueSearch } from "../QueueSearch";

import Link from "next/link";
import { ROUTES } from "@/shared/config";
import { DeliveryPointLink } from "@/features/address-search";

import { Pagination, useListPagination, useListRequest } from "@/shared/ui/pagination";
import { useCallback, useState, useTransition } from "react";
import { useModalFocus } from "@/shared/lib/useModalFocus";
import { useVisibleRefresh } from "@/shared/lib/hooks";
import { Check, MapPinOff, Phone, Truck, RefreshCw } from "lucide-react";
import { adminApiClient, getStoredAdminAccessToken, getAdminErrorMessage } from "@/shared/api";
import { formatPaymentStatus, toPriceFormat } from "@/shared/lib/format";
import { formatPhoneMask } from "@/shared/lib/format/phone";
import { confirmAction } from "@/shared/ui/action-dialog";
import { Button } from "@/shared/ui";

interface CourierOrderItem {
  id: number;
  order_number: string;
  status: string;
  customer_name: string;
  customer_phone: string;
  final_price: string | number;
  created_at: string;
  delivery_type: string;
  items_count?: number | null;
  delivery_date?: string | null;
  delivery_time_slot_label?: string | null;
  payment_method?: string | null;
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

export interface ListResult { items: CourierOrderItem[]; pages: number; total: number }

function AddressActions({ order }: { order: CourierOrderItem }) {
  const [photo, setPhoto] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [reported, setReported] = useState(false);
  const action = async (report: boolean) => {
    if (busy || (report && !await confirmAction("Сообщить об ошибке и отправить адрес на повторную проверку?"))) return;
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
    <button type="button" disabled={busy || reported} className="inline-flex min-h-11 items-center gap-1.5 text-text-secondary hover:text-accent-primary disabled:opacity-70" onClick={() => void action(true)}>
      {reported ? <Check size={15} /> : <MapPinOff size={15} />}
      {reported ? "Адрес отправлен на проверку" : "Сообщить об ошибке в адресе"}</button>
    {message && <p className="text-rose-700" role="alert">{message}</p>}
    {photo && <div role="img" aria-label="Фото подъезда"
      className="h-64 w-full rounded-xl bg-contain bg-center bg-no-repeat" style={{ backgroundImage: "url(" + photo + ")" }} />}
  </div>;
}

export default function AdminCourierView({ initialData, orderId }: { initialData: ListResult | null; orderId: number | undefined }) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [orders, setOrders] = useState<CourierOrderItem[] | null>(initialData?.items ?? null);
  const { page, setPage, limit, changeLimit, searchParams } = useListPagination();
  const [query, setQuery] = useState(() => orderId ? "" : (searchParams.get("q") ?? "").trim().slice(0, 100));
  const q = query.trim();
  const [total, setTotal] = useState(initialData?.total);
  const [pages, setPages] = useState(initialData?.pages ?? 0);
  const [isLoading, setIsLoading] = useState(!initialData);
  const [isPending, startTransition] = useTransition();
  const [handover, setHandover] = useState<CourierOrderItem | null>(null);
  const dialogRef = useModalFocus<HTMLDivElement>(!!handover, () => setHandover(null));
  const current = orders?.find(order => order.id === handover?.id);
  const unchanged = current && handover && current.status === handover.status &&
    current.payment_method === handover.payment_method && current.payment_status === handover.payment_status &&
    Number(current.final_price) === Number(handover.final_price);

  const search = (value: string) => {
    setQuery(value);
    if (q === value.trim()) return;
    setPage(1, { q: value.trim() });
    setIsLoading(true);
  };

  const loadQueue = useCallback(async (signal?: AbortSignal, background = false) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    if (!background) {
      setIsLoading(true);
      setErrorMessage(null);
    }
    try {
      const data = await adminApiClient.get<ListResult>("/api/admin/orders/courier/queue", { page, limit, order_id: orderId, q: q || undefined }, {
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

  useListRequest(loadQueue, !!initialData, q ? 260 : 0);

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

  const handleDelivered = () => {
    if (!handover || !unchanged || isPending || isLoading) return;
    const orderId = handover.id;
    setHandover(null);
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
    <div className="shift-list space-y-4">
      <div className="shift-list-head flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Мой маршрут</h1>
            {total != null && !errorMessage && <span className="shift-count" role="status" aria-label={`Заказов в очереди ${total}`}>{total}</span>}
          </div>
          <p className="mt-1 hidden text-sm text-text-secondary lg:block">Заказы, готовые к погрузке и доставке покупателям</p>
        </div>
        {!errorMessage && (
          <Button variant="secondary" disabled={isLoading || isPending} onClick={() => void loadQueue()}>
            <RefreshCw className="lg:hidden" size={19} aria-hidden="true" />
            <span className="max-lg:sr-only">Обновить очередь</span>
          </Button>
        )}
      </div>
      {!orderId && <QueueSearch value={query} onChange={search} disabled={isPending} />}
      {orderId && <Link className="text-accent-primary inline-flex min-h-11 items-center text-sm font-semibold" href={ROUTES.ADMIN_ORDERS_COURIER}>Показать всю очередь</Link>}
      {refreshFailed && !errorMessage && <p role="status" className="text-sm text-amber-800">Не удалось обновить очередь. Повторим автоматически.</p>}

      {errorMessage ? <div role="alert" className="space-y-3 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
        <p>{errorMessage}</p>
        <Button variant="secondary" disabled={isLoading || isPending} onClick={() => void loadQueue()}>Повторить загрузку</Button>
      </div> : null}
      {isLoading ? <p role="status" className="sr-only">Загрузка очереди…</p> : null}

      <div className="shift-queue" aria-busy={isLoading || isPending}>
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
                <OrderSchedule order={o} />
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-text-secondary">
                  <span>{o.customer_name}</span>
                  <a href={`tel:${o.customer_phone}`} className="flex min-h-11 items-center gap-2 rounded-xl bg-accent-light px-3 text-sm font-bold text-accent-primary">
                    <Phone size={16} /> {formatPhoneMask(o.customer_phone)}
                  </a>
                  <span>Сумма заказа: {toPriceFormat(o.final_price)}</span>
                  <span>Оплата: {formatPaymentStatus(o.payment_status)}</span>
                </div>
                <p className="mt-3 text-base font-bold">Адрес: {o.address ? [o.address.city, o.address.street, `д. ${o.address.house}`, o.address.building && `корп. ${o.address.building}`, o.address.apartment && `кв. ${o.address.apartment}`].filter(Boolean).join(", ") : "не указан"}</p>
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
                ) : o.payment_method === "on_delivery" || o.payment_status === "paid" ? (
                  <Button
                    onClick={() => setHandover(o)}
                    disabled={isPending || isLoading}
                    className="h-11 w-full gap-1.5 bg-emerald-600 px-4 text-xs hover:bg-emerald-700 sm:h-9 sm:w-auto"
                  >
                    <Check size={14} /> Вручено покупателю
                  </Button>
                ) : (
                  <span className="text-sm text-amber-800">Ожидаем подтверждения онлайн-оплаты</span>
                )}
              </div>
            </article>
          ))
        ) : isLoading && !orders ? null : (
          <div className="py-12 text-center text-sm text-text-secondary" role="status">
            {errorMessage ? "Данные очереди недоступны" : orderId ? "Заказ больше не в вашей очереди." : q ? "Таких заказов нет. Проверьте номер или имя." : "Все заказы доставлены!"}
          </div>
        )}
      </div>
      {handover && (
        <div className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-black/40 p-4"
          onClick={event => { if (event.target === event.currentTarget) setHandover(null); }}>
          <div ref={dialogRef} role="alertdialog" aria-modal="true" aria-labelledby="handover-title"
            aria-describedby="handover-details" tabIndex={-1}
            className="w-full max-w-sm overflow-hidden rounded-3xl bg-white text-center shadow-xl">
            <h2 id="handover-title" className="px-5 pt-5 text-lg font-bold">Подтвердить вручение</h2>
            <div id="handover-details" className="space-y-2 px-5 py-4 text-sm">
              <p className="break-all font-semibold">Заказ №{handover.order_number}</p>
              {!unchanged ? <p>Заказ изменился. Проверьте данные ещё раз.</p>
                : handover.payment_status === "paid" ? <p>Уже оплачен. Повторно брать оплату не нужно.</p>
                : <p>Получите от покупателя <strong>{toPriceFormat(handover.final_price)}</strong>. После подтверждения заказ будет отмечен оплаченным.</p>}
            </div>
            <div className="flex flex-wrap border-t border-slate-200 text-sm font-semibold">
              <button type="button" className="min-h-12 flex-1 px-4 py-2 text-slate-600 hover:bg-slate-50"
                onClick={() => setHandover(null)}>Назад</button>
              {unchanged && (
                <button type="button" disabled={isPending || isLoading} onClick={handleDelivered}
                  className="min-h-12 flex-[2] border-l border-slate-200 px-4 py-2 text-emerald-700 hover:bg-emerald-50">
                  {handover.payment_status === "paid" ? "Подтвердить вручение" : "Оплата получена"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {!orderId && <Pagination page={page} pages={pages} limit={limit} onLimitChange={changeLimit} onPageChange={setPage} disabled={isLoading || isPending} />}
    </div>
  );
}
