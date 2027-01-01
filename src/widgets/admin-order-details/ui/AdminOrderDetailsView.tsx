"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { requestAssemblyWeights } from "@/features/weigh-order";
import { DeliveryPointLink } from "@/features/address-search";

import { useFormChanges } from "@/shared/lib/useFormChanges";

import { Thumbnail } from "@/shared/ui/thumbnail/Thumbnail";
import { confirmAction } from "@/shared/ui/action-dialog";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Phone, Printer, RefreshCw, Save, X } from "lucide-react";
import { adminOrderApi, type AdminOrderDetailResponse } from "@/entities/admin-order";
import { paymentApi, RefundHistory, type PaymentDetailResponse } from "@/entities/payment";
import { getStoredAdminAccessToken, getAdminErrorMessage, isApiErrorStatus } from "@/shared/api";
import { ROUTES } from "@/shared/config";
import { OrderStatusBadge, PaymentStatusBadge, SyncStatusBadge } from "@/shared/ui";
import { toPriceFormat, formatOrderStatus, formatPaymentStatus, formatSyncStatus, formatDeliveryType, formatUnit, ORDER_STATUS_LABELS } from "@/shared/lib/format";
import { formatPhoneMask } from "@/shared/lib/format/phone";
import { useIsHydrated, useVisibleRefresh } from "@/shared/lib/hooks";

interface AdminOrderDetailsViewProps {
  initialOrder: AdminOrderDetailResponse;
  initialPayment: PaymentDetailResponse | null;
}

type ActionName =
  | "cancel"
  | "comment"
  | "confirm"
  | "payment-cancel"
  | "refund"
  | "status"
  | "sync";

const ORDER_STATUS_TRANSITIONS: Record<string, string[]> = {
  created: ["confirmed", "awaiting_confirmation", "assembling"],
  paid: ["assembling"],
  in_delivery: ["delivered", "completed"],
  pending_payment: ["new"],
  new: ["confirmed", "awaiting_confirmation", "assembling"],
  confirmed: ["assembling"],
  awaiting_confirmation: ["confirmed", "assembling"],
  assembling: ["assembled", "delivering"],
  assembled: ["ready_for_pickup", "delivering", "completed"],
  ready_for_pickup: ["completed"],
  delivering: ["delivered", "completed"],
  delivered: ["completed"],
  completed: [],
  cancelled: [],
};

export const AdminOrderDetailsView = ({
  initialOrder,
  initialPayment,
}: AdminOrderDetailsViewProps) => {
  const [pane, setPane] = useState("items");
  const isHydrated = useIsHydrated();
  const [order, setOrder] = useState(initialOrder);
  const [commentDraft, setCommentDraft] = useState(initialOrder.comment ?? "");
  const [internalCommentDraft, setInternalCommentDraft] = useState(initialOrder.internal_comment ?? "");
  const hasCommentChanges = commentDraft !== (order.comment ?? "") || internalCommentDraft !== (order.internal_comment ?? "");
  const changes = useFormChanges(order.id, hasCommentChanges);
  const [payment, setPayment] = useState(initialPayment);
  const [pendingAction, setPendingAction] = useState<ActionName | null>(null);
  const [notifyCustomer, setNotifyCustomer] = useState(true);
  const [selectedStatus, setSelectedStatus] = useState(initialOrder.status);
  const [statusComment, setStatusComment] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isPickup = order.delivery_type === "pickup";
  const isPaid = order.payment_status === "paid";
  const waitingForPayment = !isPaid && order.payment_method !== "on_delivery";
  const canHandOff = isPickup ? order.status === "ready_for_pickup" : ["delivering", "in_delivery"].includes(order.status);
  const isHandoff = (status: string) => order.status !== "delivered" && ["delivered", "completed"].includes(status);
  const availableStatuses = [order.status, ...(ORDER_STATUS_TRANSITIONS[order.status] ?? [])]
    .filter((status, index, statuses) => statuses.indexOf(status) === index)
    .filter(status => status === order.status || (
      !(waitingForPayment && isHandoff(status)) &&
      (order.delivery_type !== "pickup" || !["delivering", "delivered"].includes(status)) &&
      (order.delivery_type !== "delivery" || status !== "ready_for_pickup")
    ));
  const cancelled = ["cancelled", "canceled"].includes(order.status);
  const closed = cancelled || order.status === "completed";
  const canCancelOrder = !closed && order.status !== "delivered";
  const canEditComments = ["created", "paid", "pending_payment", "new", "confirmed", "awaiting_confirmation", "assembling", "assembled", "ready_for_pickup"].includes(order.status);
  const canConfirmOrder = ["created", "new", "awaiting_confirmation"].includes(order.status) ||
    (order.status === "pending_payment" && order.payment_method === "on_delivery" && order.payment_status !== "paid");

  useEffect(() => {
    setSelectedStatus(order.status);
  }, [order.status]);

  const refreshFailed = useVisibleRefresh(async (signal) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    const updated = await adminOrderApi.getById(order.id, token, signal);
    if (signal.aborted || token !== getStoredAdminAccessToken()) return;

    setCommentDraft((draft) => draft === (order.comment ?? "") ? updated.comment ?? "" : draft);
    setInternalCommentDraft((draft) => draft === (order.internal_comment ?? "") ? updated.internal_comment ?? "" : draft);
    setPayment((current) =>
      current && current.id === updated.payment?.id && current.status === updated.payment.status ? current : null,
    );
    setOrder(updated);
  }, pendingAction === null, 15_000, "staff-orders");

  const runAction = async (action: ActionName, handler: () => Promise<void>): Promise<boolean | void> => {
    setPendingAction(action);
    setError(null);
    setMessage(null);

    try {
      await handler();
      try {
        const updatedOrder = await adminOrderApi.getById(order.id, getStoredAdminAccessToken());
        setOrder(updatedOrder);
        if (action === "comment") {
          setCommentDraft(updatedOrder.comment ?? "");
          setInternalCommentDraft(updatedOrder.internal_comment ?? "");
        }
        setPayment(null);
      } catch {
        setError("Действие выполнено, но обновить данные заказа не удалось. Обновите страницу.");
      }
      return true;
    } catch (err: unknown) {
      const message = getAdminErrorMessage(err, "Операция не выполнена. Проверьте данные или войдите заново.");
      setError(message);
      if (action === "sync" || action === "refund" || action === "payment-cancel") {
        try {
          const fresh = await adminOrderApi.getById(order.id, getStoredAdminAccessToken());
          setOrder(fresh);
          setPayment(null);
          if (action === "payment-cancel" && fresh.payment?.id === order.payment?.id &&
              fresh.payment?.status === "cancelled") {
            setError(null);
            setMessage("Платёж отменён. Заказ сохранён.");
          }
          if (action === "refund" && isApiErrorStatus(err, 409)) {
            setError(fresh.payment?.refund_status === "refunded"
              ? "Деньги уже возвращены полностью. Повторный возврат не выполнен."
              : "Сумма к возврату изменилась. Сверьте остаток и историю возвратов.");
          }
        } catch {
          setError(message + " Обновить данные заказа не удалось. Обновите страницу.");
        }
      }
    } finally {
      setPendingAction(null);
    }
  };

  const handleUpdateComment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);

    return runAction("comment", async () => {
      await adminOrderApi.update(order.id, {
        comment: getNullableFormValue(formData, "comment"),
        internal_comment: getNullableFormValue(formData, "internal_comment"),
      });
      setOrder((currentOrder) => ({
        ...currentOrder,
        comment: getNullableFormValue(formData, "comment"),
        internal_comment: getNullableFormValue(formData, "internal_comment"),
      }));
    });
  };

  const changeStatus = async (status: string, comment: string | null) => {
    if (!status || status === order.status || !availableStatuses.includes(status)) {
      setError("Укажите новый статус заказа.");
      return;
    }
    const handoff = isHandoff(status);
    if (handoff || status === "ready_for_pickup") {
      const title = handoff ? (isPickup ? "Выдать заказ" : "Подтвердить вручение") : "Заказ готов к выдаче";
      const detail = handoff
        ? isPaid ? "Заказ уже оплачен. Повторно брать оплату не нужно."
          : `Получите от покупателя ${toPriceFormat(order.final_price)}. Заказ будет отмечен оплаченным.`
        : notifyCustomer ? "Покупатель получит сообщение, что заказ можно забрать." : "Уведомление покупателю отключено.";
      if (!await confirmAction(`${title} №${order.order_number}?\n${detail}`)) return;
    }
    await runAction("status", async () => {
      if (handoff) {
        const latest = await adminOrderApi.getById(order.id, getStoredAdminAccessToken());
        if (order.status !== latest.status || order.payment_status !== latest.payment_status ||
            order.payment_method !== latest.payment_method || Number(order.final_price) !== Number(latest.final_price)) {
          setOrder(latest);
          setError("Заказ изменился. Проверьте оплату и сумму перед выдачей.");
          return;
        }
      }
      const details = order.status === "assembling" && (status === "assembled" || status === "delivering")
        ? await requestAssemblyWeights(order, getStoredAdminAccessToken()) : {};
      if (!details) return;
      const response = await adminOrderApi.updateStatus(order.id, { ...details, comment, status, notify_customer: notifyCustomer });
      setStatusComment((draft) => draft === statusComment ? "" : draft);
      setOrder((currentOrder) => ({ ...currentOrder, status: response.status }));
      setMessage("Статус заказа обновлен.");
    });
  };

  const handleStatusUpdate = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void changeStatus(getRequiredFormValue(data, "status"), getNullableFormValue(data, "comment"));
  };

  const handleConfirm = (): void => {
    void runAction("confirm", async () => {
      const response = await adminOrderApi.confirm(order.id, { notify_customer: notifyCustomer });
      setOrder((currentOrder) => ({
        ...currentOrder,
        status: response.order.status,
      }));
      setMessage(response.message);
    });
  };

  const handleCancelOrder = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);

    const reason = getNullableFormValue(formData, "reason");
    const refund = isPaid || order.payment_status === "partial_refunded";
    const summary = [
      `Отменить заказ №${order.order_number}?`,
      `${isPickup ? "Самовывоз" : "Доставка"} · ${toPriceFormat(order.final_price)}`,
      "Товары вернутся в продажу.",
      refund && "Заказ оплачен. После отмены проверьте возврат в разделе «Оплата».",
      notifyCustomer ? "Покупателю отправим уведомление." : "Уведомление покупателю отключено.",
    ].filter(Boolean).join("\n");
    if (!await confirmAction(summary, { accept: "Отменить заказ", cancel: "Назад" })) return;

    void runAction("cancel", async () => {
      const latest = await adminOrderApi.getById(order.id, getStoredAdminAccessToken());
      if (order.status !== latest.status || order.payment_status !== latest.payment_status ||
          order.payment?.status !== latest.payment?.status || Number(order.final_price) !== Number(latest.final_price)) {
        setOrder(latest);
        setError("Заказ изменился. Проверьте статус и оплату перед отменой.");
        return;
      }
      const response = await adminOrderApi.cancel(order.id, { reason, notify_customer: notifyCustomer });
      setOrder((currentOrder) => ({
        ...currentOrder,
        cancel_reason: response.order.cancel_reason ?? reason,
        cancelled_by: "admin",
        status: response.order.status,
      }));
      setMessage(response.message);
    });
  };

  const handleSync = (): void => {
    void runAction("sync", async () => {
      const response = await adminOrderApi.sync1C(order.id);
      setOrder((currentOrder) => ({
        ...currentOrder,
        external_1c_id: response.external_1c_id ?? null,
        last_sync_at: response.last_sync_at ?? null,
        sync_status: response.sync_status,
        sync_error: null,
        sync_error_code: null,
      }));
      setMessage("Заказ синхронизирован с 1С.");
    });
  };

  const paymentSummary = payment ?? order.payment;
  const refundStatus = order.payment?.refund_status;
  const refundableAmount = order.payment?.refundable_amount;
  const hasActivePayment = paymentSummary && ["pending", "waiting_for_capture", "authorized"].includes(paymentSummary.status);
  const canCancelPayment = hasActivePayment && order.payment?.can_cancel === true &&
    order.payment.id === paymentSummary.id && order.payment.status === paymentSummary.status &&
    Number(paymentSummary.amount) > 0 && Number(paymentSummary.amount) === Number(order.payment.amount);

  const handlePaymentCancel = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canCancelPayment || !paymentSummary || pendingAction) return;
    const token = getStoredAdminAccessToken();
    const formData = new FormData(event.currentTarget);
    const accepted = await confirmAction(
      `Отменить платёж на ${toPriceFormat(paymentSummary.amount)}?\nЗаказ ${order.order_number} сохранится. Для отмены заказа потребуется отдельное действие.`,
      { cancel: "Оставить", accept: "Отменить платёж" },
    );
    if (!accepted || !token || token !== getStoredAdminAccessToken()) return;

    void runAction("payment-cancel", async () => {
      const latest = await adminOrderApi.getById(order.id, token);
      if (token !== getStoredAdminAccessToken()) return;
      if (!latest.payment?.can_cancel || latest.payment.id !== paymentSummary.id ||
          latest.payment.status !== paymentSummary.status || Number(latest.payment.amount) !== Number(paymentSummary.amount)) {
        setError("Статус платежа изменился. Отмену не отправили.");
        return;
      }
      const response = await paymentApi.cancel(
        paymentSummary.id,
        { reason: getNullableFormValue(formData, "reason") },
        token,
      );
      setMessage(response.message);
    });
  };

  const canRefundPayment = paymentSummary?.status === "paid" && paymentSummary.id === order.payment?.id &&
    !["pending", "refunded"].includes(refundStatus ?? "") && Number(refundableAmount) > 0;

  const handlePaymentRefund = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canRefundPayment || !paymentSummary || !refundableAmount || pendingAction) return;

    const form = event.currentTarget;
    const formData = new FormData(form);
    const amount = getNullableFormValue(formData, "amount")?.replace(",", ".") ?? refundableAmount;
    setMessage(null);
    if (!/^\d+(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
      setError("Введите положительную сумму с точностью до копейки.");
      return;
    }
    if (Number(amount) > Number(refundableAmount)) {
      setError(`Сумма превышает доступный остаток. Можно вернуть до ${toPriceFormat(refundableAmount)}.`);
      return;
    }
    if (!await confirmAction(`Вернуть ${toPriceFormat(amount)} по заказу №${order.order_number}?`)) return;

    void runAction("refund", async () => {
      const response = await paymentApi.refund(
        paymentSummary.id,
        {
          amount,
          expected_available: refundableAmount,
          reason: getNullableFormValue(formData, "reason"),
        },
        getStoredAdminAccessToken(),
      );
      form.reset();
      setOrder(current => current.payment
        ? { ...current, payment: { ...current.payment, refundable_amount: "0" } }
        : current);
      setMessage(response.message);
    });
  };

  const cancellation = cancelled && (
    <section aria-label="Причина отмены" className="rounded-2xl border border-border bg-white p-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-bold">
          {order.cancelled_by === "admin" ? "Магазин отменил заказ" : order.cancelled_by === "customer" ? "Покупатель отменил заказ" : "Заказ отменён"}
        </h2>
        {order.cancelled_at && <time dateTime={order.cancelled_at} className="text-sm text-text-muted">{formatDate(order.cancelled_at)}</time>}
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm">{order.cancel_reason?.trim() || "Причина не указана"}</p>
    </section>
  );

  return (
    <div className="shift-order space-y-6" data-pane={pane}>
      <fieldset className="min-w-0 space-y-6" disabled={!isHydrated || pendingAction !== null}>
      <div className="space-y-3 md:hidden">
        <div className="shift-list-head shift-record-head space-y-3">
          <div className="flex items-center justify-between">
            <Link className="shift-back flex min-h-11 items-center gap-1 text-accent-primary" href={ROUTES.ADMIN_ORDERS}><ArrowLeft size={19} />Заказы</Link>
            <Link className="flex min-h-11 items-center gap-2 text-sm font-semibold" href={ROUTES.ADMIN_ORDER_PRINT(order.id)}><Printer size={18} />Печать</Link>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1>{order.order_number}</h1><strong className="text-xl">{toPriceFormat(order.final_price)}</strong>
          </div>
          <div className="flex flex-wrap gap-2">
            <OrderStatusBadge status={order.status} />
            <PaymentStatusBadge orderStatus={order.status} status={order.payment_status ?? paymentSummary?.status} />
          </div>
        </div>
        {cancellation}
        <div className="rounded-2xl bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <b>{order.customer.name}</b>
              <p className="text-sm text-text-muted">{formatPhoneMask(order.customer.phone)}</p>
            </div>
            {order.customer.phone && <a className="grid size-12 shrink-0 place-items-center rounded-full bg-accent-light text-accent-primary"
              aria-label="Позвонить клиенту" href={`tel:${order.customer.phone.replace(/[^+0-9]/g, "")}`}><Phone size={20} /></a>}
          </div>
          <p className="mt-3 border-t border-border pt-3 text-sm">
            <b>{formatDeliveryType(order.delivery_type)}</b> · {order.delivery_type === "pickup" ? formatPickupPoint(order) : formatDeliveryAddress(order)}
          </p>
          {order.delivery_time_slot_label && <p className="text-sm">{order.delivery_time_slot_label}</p>}
        </div>
        <div className="shift-switch" aria-label="Раздел заказа">
          {([["items", "Состав"], ["delivery", "Клиент"], ["process", "Статус"], ["money", "Оплата"]] as const).map(([key, title]) => (
            <button type="button" key={key} aria-pressed={pane === key} onClick={() => setPane(key)}>{title}</button>
          ))}
        </div>
        {pane === "process" && <p className="text-sm text-text-secondary">Создан {formatDate(order.created_at)} · ID {order.id}</p>}
      </div>
      <section className="shift-actions flex flex-wrap items-start justify-between gap-4">
        <div className="hidden md:block">
          <Link
            prefetch={false}
            className="text-text-secondary hover:text-accent-primary inline-flex items-center gap-2 text-sm font-bold transition"
            href={ROUTES.ADMIN_ORDERS}
          >
            <ArrowLeft size={16} />
            Заказы
          </Link>
          <h1 className="text-text-primary mt-3 text-2xl font-bold sm:text-3xl">
            {order.order_number}
          </h1>
          <p className="text-text-secondary mt-2">
            Создан {formatDate(order.created_at)} · ID {order.id}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {!closed && (
            <label className="border-border inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-semibold">
              <input
                type="checkbox"
                checked={notifyCustomer}
                disabled={pendingAction !== null}
                onChange={(event) => setNotifyCustomer(event.target.checked)}
                className="accent-accent-primary size-4"
              />
              Уведомить клиента
            </label>
          )}
          <Link
            prefetch={false}
            className="border-border hover:bg-bg-hover hidden md:inline-flex h-11 items-center gap-2 rounded-lg border px-4 text-sm font-bold transition disabled:opacity-60"
            href={ROUTES.ADMIN_ORDER_PRINT(order.id)}
          >
            <Printer size={17} />
            Печать
          </Link>
          <button
            className="border-border hover:bg-bg-hover inline-flex h-11 items-center gap-2 rounded-lg border px-4 text-sm font-bold transition disabled:opacity-60"
            disabled={pendingAction === "sync" || ["draft", "pending_payment"].includes(order.status) || order.sync_status === "synced"}
            onClick={handleSync}
            type="button"
          >
            <RefreshCw size={17} />
            Синхронизация 1С
          </button>
          <button
            className={`bg-accent-primary text-accent-contrast hover:bg-accent-hover h-11 items-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:opacity-60 ${canConfirmOrder ? "inline-flex" : "hidden"}`}
            disabled={!canConfirmOrder || pendingAction === "confirm"}
            onClick={handleConfirm}
            type="button"
          >
            <Check size={17} />
            Подтвердить
          </button>
          {isPickup && order.status === "assembled" && (
            <button type="button" className="shift-primary"
              onClick={() => void changeStatus("ready_for_pickup", statusComment.trim() || null)}>
              <Check size={17} /> Готов к выдаче
            </button>
          )}
          {canHandOff && (waitingForPayment ? (
            <p role="status" className="self-center text-sm font-semibold text-amber-800">Ожидаем подтверждения онлайн-оплаты</p>
          ) : (
            <button type="button" className="shift-primary"
              onClick={() => void changeStatus(isPickup ? "completed" : "delivered", statusComment.trim() || null)}>
              <Check size={17} /> {isPickup ? "Выдать заказ" : "Заказ доставлен"}
            </button>
          ))}
        </div>
      </section>

      {message ? <Alert tone="success">{message}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {refreshFailed && <p role="status" className="text-sm text-amber-800">Не удалось обновить заказ. Повторим автоматически.</p>}

      <section className="hidden gap-4 md:grid md:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Статус заказа" value={<OrderStatusBadge size="md" status={order.status} />} />
        <SummaryCard
          label="Статус оплаты"
          value={<PaymentStatusBadge orderStatus={order.status} size="md" status={order.payment_status ?? paymentSummary?.status} />}
        />
        <SummaryCard label="Сумма" value={toPriceFormat(order.final_price)} />
        <SummaryCard label="Синхронизация 1С" value={<SyncStatusBadge size="md" status={order.sync_status} />} />
      </section>

      {cancelled && <div className="hidden md:block">{cancellation}</div>}

      <section className="shift-panels grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <Card active={pane === "delivery"} title="Клиент и контакты">
            <div className="grid gap-4 md:grid-cols-2">
              <DetailRow label="Имя" value={order.customer.name} />
              <DetailRow label="Телефон" value={formatPhoneMask(order.customer.phone)} />
              <DetailRow label="Электронная почта" value={order.customer.email ?? "-"} />
              <DetailRow label="Номер клиента" value={String(order.customer.id)} />
            </div>
          </Card>

          <Card active={pane === "items"} title="Товары">
            <ul className="divide-y divide-border md:hidden">
              {order.items.map(item => (
                <li key={item.id} className="flex items-center gap-3 py-3 text-sm">
                  <ItemPhoto src={item.preview_image_url} />
                  <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <b>{item.product_name}</b>
                    <p className="mt-1 text-text-muted">{formatQuantity(item.quantity)} {formatUnit(item.unit)} × {toPriceFormat(item.price)}</p>
                    <p className="mt-1 text-xs text-text-secondary">{item.article ? `Арт. ${item.article}` : `ID товара ${item.product_id}`}</p>
                  </div>
                  <b className="shrink-0">{toPriceFormat(item.final_price)}</b>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto md:block" role="region" tabIndex={0} aria-label="Товары заказа">
              <table className="admin-records w-full min-w-[720px] border-collapse text-left">
                <thead className="text-text-muted bg-bg-secondary text-xs uppercase">
                  <tr>
                    <TableHeader>Товар</TableHeader>
                    <TableHeader>Количество</TableHeader>
                    <TableHeader>Цена</TableHeader>
                    <TableHeader>Итого</TableHeader>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((item) => (
                    <tr className="border-border border-t" key={item.id}>
                      <TableCell label="Товар">
                        <div className="flex items-center gap-3">
                          <ItemPhoto src={item.preview_image_url} />
                          <div className="min-w-0 [overflow-wrap:anywhere]">
                            <p className="font-bold text-text-primary">{item.product_name}</p>
                            <p className="mt-1 text-xs text-text-secondary">{item.article ? `Арт. ${item.article}` : `ID товара ${item.product_id}`}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell label="Количество">
                        {formatQuantity(item.quantity)} {formatUnit(item.unit)}
                      </TableCell>
                      <TableCell label="Цена">{toPriceFormat(item.price)}</TableCell>
                      <TableCell label="Итого">{toPriceFormat(item.final_price)}</TableCell>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card active={pane === "delivery"} title="Доставка или самовывоз">
            <div className="grid gap-4 md:grid-cols-2">
              <DetailRow label="Тип" value={formatDeliveryType(order.delivery_type)} />
              <DetailRow label="Стоимость" value={toPriceFormat(order.delivery_price)} />
              <div>
                <DetailRow label="Адрес" value={formatDeliveryAddress(order)} />
                {order.address && <DeliveryPointLink {...order.address} />}
              </div>
              <DetailRow label="Пункт самовывоза" value={formatPickupPoint(order)} />
              <DetailRow label="Дата получения" value={order.delivery_date
                ? new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", dateStyle: "long" }).format(new Date(order.delivery_date))
                : "Не выбрана"} />
              <DetailRow label="Время получения" value={order.delivery_time_slot_label ?? (order.delivery_time_slot_id ? `Интервал №${order.delivery_time_slot_id}` : "Не выбрано")} />
            </div>
          </Card>

          <Card active={pane === "process"} title="История статусов">
            {order.status_history && order.status_history.length > 0 ? (
              <div className="space-y-3">
                {order.status_history.map((item) => (
                  <div
                    className="border-border rounded-lg border p-3"
                    key={`${item.status}-${item.created_at}`}
                  >
                    <p className="text-text-primary font-bold">{formatOrderStatus(item.status)}</p>
                    <p className="text-text-muted mt-1 text-sm">{formatDate(item.created_at)}</p>
                    {item.comment ? (
                      <p className="text-text-secondary mt-2 text-sm [overflow-wrap:anywhere]">{item.comment}</p>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-text-secondary">История статусов пока пустая.</p>
            )}
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card active={pane === "items"} title="Суммы">
            <div className="space-y-3">
              <DetailRow label="Товары" value={toPriceFormat(order.subtotal)} />
              <DetailRow label="Скидка" value={toPriceFormat(order.discount_amount)} />
              <DetailRow label="Промокод" value={toPriceFormat(order.promo_discount_amount)} />
              {order.points_spent ? (
                <DetailRow label="Оплата бонусами" value={toPriceFormat(-order.points_spent)} />
              ) : null}
              <DetailRow label="Доставка" value={toPriceFormat(order.delivery_price)} />
              <div className="border-border border-t pt-3">
                <DetailRow label="Итого" value={toPriceFormat(order.final_price)} strong />
              </div>
            </div>
          </Card>

          <Card active={pane === "delivery"} title="Комментарии">
            {canEditComments || hasCommentChanges ? (
              <form {...changes.bindings} className="space-y-3" onSubmit={changes.submit(handleUpdateComment)}>
                <Textarea
                  value={commentDraft}
                  onChange={setCommentDraft}
                  label="Комментарий клиента"
                  name="comment"
                  readOnly={!canEditComments}
                />
                <Textarea label="Внутренний комментарий" name="internal_comment" value={internalCommentDraft} onChange={setInternalCommentDraft} readOnly={!canEditComments} />
                <SubmitButton disabled={!canEditComments || pendingAction === "comment" || !hasCommentChanges} icon={<Save size={16} />}>
                  Сохранить
                </SubmitButton>
              </form>
            ) : (
              <div className="space-y-3 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
                {order.comment && <p><b className="block">Комментарий клиента</b>{order.comment}</p>}
                {order.internal_comment && <p><b className="block">Внутренний комментарий</b>{order.internal_comment}</p>}
                {!order.comment && !order.internal_comment && <p className="text-text-muted">Комментариев нет</p>}
              </div>
            )}
            {!canEditComments && hasCommentChanges && (
              <p role="status" className="mt-3 text-sm text-amber-800">Статус заказа изменился. Скопируйте черновик, сохранить его уже нельзя.</p>
            )}
          </Card>

          {!closed && (
            <Card active={pane === "process"} title="Статус заказа">
              <form className="space-y-3" onSubmit={handleStatusUpdate}>
                <label className="block">
                  <span className="text-text-secondary mb-1.5 block text-xs font-bold">Новый статус</span>
                  <select
                    name="status"
                    value={selectedStatus}
                    onChange={(event) => setSelectedStatus(event.target.value)}
                    className="border-border bg-bg-primary focus:border-accent-primary h-11 w-full rounded-lg border px-3 text-sm font-semibold outline-none cursor-pointer"
                    required
                  >
                    {availableStatuses.map((status) => (
                      <option key={status} value={status}>
                        {ORDER_STATUS_LABELS[status] ?? formatOrderStatus(status)}
                      </option>
                    ))}
                  </select>
                </label>
                <Textarea label="Комментарий к статусу" name="comment" value={statusComment} onChange={setStatusComment} />
                <SubmitButton disabled={pendingAction === "status" || selectedStatus === order.status} icon={<Save size={16} />}>
                  Сменить статус
                </SubmitButton>
              </form>
            </Card>
          )}

          {canCancelOrder && (
            <Card active={pane === "process"} title="Отмена заказа">
              <details>
                <summary className="cursor-pointer py-2 font-semibold text-error">Указать причину отмены</summary>
                <form className="space-y-3" onSubmit={handleCancelOrder}>
                  <Textarea label="Причина отмены" name="reason" />
                  <p className="text-text-secondary text-sm">Покупатель увидит причину в заказе.</p>
                  {hasActivePayment ? (
                    <p className="text-text-secondary text-sm">
                      {canCancelPayment
                        ? "Для отмены заказа сначала отмените активный платёж в разделе «Оплата»."
                        : "Сейчас платёж нельзя отменить. Уточните его статус перед отменой заказа."}
                    </p>
                  ) : null}
                  <SubmitButton
                    tone="danger"
                    disabled={pendingAction === "cancel" || Boolean(hasActivePayment)}
                    icon={<X size={16} />}
                  >
                    Отменить заказ
                  </SubmitButton>
                </form>
              </details>
            </Card>
          )}

          <Card active={pane === "process"} title="1С">
            <div className="space-y-3">
              <DetailRow label="Синхронизация 1С" value={formatSyncStatus(order.sync_status)} />
              <DetailRow label="Номер документа в 1С" value={order.external_1c_id ?? "-"} />
              <DetailRow label="Последняя синхронизация" value={formatDate(order.last_sync_at)} />
              <DetailRow label="Ошибка" value={order.sync_error ?? "-"} />
              <DetailRow label="Код ошибки" value={order.sync_error_code ?? "-"} />
            </div>
          </Card>

          <Card active={pane === "money"} title="Оплата">
            {paymentSummary ? (
              <div className="space-y-4">
                <div className="space-y-3">
                  <DetailRow label="Номер платежа" value={String(paymentSummary.id)} />
                  <DetailRow label={refundStatus ? "Исходный платёж" : "Статус"} value={formatPaymentStatus(paymentSummary.status)} />
                  <DetailRow label="Возврат" value={refundStatus === "pending" ? "Ожидает подтверждения возврата" : refundStatus ? formatPaymentStatus(refundStatus) : "Нет"} />
                  <DetailRow label={refundStatus ? "До возвратов" : "Сумма"} value={toPriceFormat(paymentSummary.amount)} />
                  <DetailRow label="Валюта" value={paymentSummary.currency === "RUB" ? "Рубли (₽)" : paymentSummary.currency} />
                  <DetailRow label="Провайдер" value={paymentSummary.provider === "tbank" ? "Т-Банк" : paymentSummary.provider === "mock" ? "Тестовый провайдер" : (paymentSummary.provider ?? "-")} />
                  <DetailRow label="Ссылка оплаты" value={getPaymentUrl(paymentSummary)} />
                  <DetailRow
                    label="Создан"
                    value={formatDate(getPaymentCreatedAt(paymentSummary))}
                  />
                  <DetailRow
                    label="Обновлен"
                    value={formatDate(getPaymentUpdatedAt(paymentSummary))}
                  />
                  <DetailRow label="Оплачен" value={formatDate(paymentSummary.paid_at)} />
                </div>
                <RefundHistory payment={order.payment} />

                {canCancelPayment && (
                  <form className="space-y-3" onSubmit={handlePaymentCancel}>
                    <Textarea label="Причина отмены оплаты" name="reason" />
                    <SubmitButton
                      tone="secondary"
                      disabled={pendingAction !== null}
                      icon={<X size={16} />}
                    >
                      Отменить оплату
                    </SubmitButton>
                  </form>
                )}

                <form className="space-y-3" onSubmit={handlePaymentRefund}>
                  {canRefundPayment ? (
                    <p className="text-text-secondary text-sm">
                      Доступно к возврату {toPriceFormat(refundableAmount)}. Оставьте сумму пустой, чтобы вернуть весь остаток.
                    </p>
                  ) : paymentSummary.provider === "robokassa" && paymentSummary.status === "paid" && !refundStatus ? (
                    <p className="text-text-secondary text-sm">Возврат через админку для этого провайдера недоступен.</p>
                  ) : null}
                  <fieldset hidden={!canRefundPayment} disabled={!canRefundPayment} className="min-w-0 space-y-3">
                    <Input label="Сумма возврата" name="amount" placeholder={canRefundPayment && refundableAmount ? refundableAmount : ""} />
                    <Textarea label="Причина возврата" name="reason" />
                    <SubmitButton
                      disabled={pendingAction === "refund" || !canRefundPayment}
                      icon={<RefreshCw size={16} />}
                    >
                      Возврат
                    </SubmitButton>
                  </fieldset>
                </form>
              </div>
            ) : (
              <p className="text-text-secondary">Платеж не привязан к заказу.</p>
            )}
          </Card>
        </div>
      </section>
      </fieldset>
    </div>
  );
};

const SummaryCard = ({ label, value }: { label: string; value: ReactNode }) => {
  return (
    <article className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
      <p className="text-text-secondary text-sm">{label}</p>
      <p className="text-text-primary mt-2 text-xl font-bold break-words">{value}</p>
    </article>
  );
};

const Card = ({ active, children, title }: { active: boolean; children: ReactNode; title: string }) => {
  return (
    <section data-visible={active} className="border-border bg-bg-primary shadow-soft min-w-0 rounded-lg border p-5">
      <h2 className="text-text-primary text-lg font-bold">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
};

const DetailRow = ({
  label,
  strong = false,
  value,
}: {
  label: string;
  strong?: boolean;
  value: string;
}) => {
  return (
    <div className="flex items-start justify-between gap-4 text-sm">
      <span className="text-text-muted shrink-0">{label}</span>
      <span
        className={
          strong ? "text-text-primary min-w-0 text-right font-bold [overflow-wrap:anywhere]" : "text-text-primary min-w-0 text-right [overflow-wrap:anywhere]"
        }
      >
        {value}
      </span>
    </div>
  );
};

const Input = ({
  defaultValue,
  label,
  name,
  placeholder,
  required = false,
}: {
  defaultValue?: string;
  label: string;
  name: string;
  placeholder?: string;
  required?: boolean;
}) => {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-bold">{label}</span>
      <input
        className="border-border focus:border-accent-primary placeholder:text-text-muted h-11 w-full rounded-lg border bg-transparent px-3 text-sm transition outline-none"
        defaultValue={defaultValue}
        name={name}
        inputMode={name === "amount" ? "decimal" : undefined}
        placeholder={placeholder}
        required={required}
        type="text"
      />
    </label>
  );
};

const Textarea = ({
  defaultValue,
  label,
  name,
  value,
  onChange,
  readOnly,
}: {
  defaultValue?: string;
  label: string;
  name: string;
  value?: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
}) => {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-bold">{label}</span>
      <textarea
        className="border-border focus:border-accent-primary placeholder:text-text-muted min-h-24 w-full resize-y rounded-lg border bg-transparent px-3 py-2 text-sm transition outline-none"
        defaultValue={defaultValue}
        name={name}
        readOnly={readOnly}
        value={value}
        onChange={onChange ? event => onChange(event.target.value) : undefined}
      />
    </label>
  );
};

const SubmitButton = ({
  children,
  disabled,
  icon,
  tone = "primary",
}: {
  children: ReactNode;
  disabled: boolean;
  icon: ReactNode;
  tone?: "danger" | "primary" | "secondary";
}) => {
  const className =
    tone === "danger"
      ? "bg-error text-white hover:opacity-90"
      : tone === "secondary"
        ? "border-border hover:bg-bg-hover border"
        : "bg-accent-primary text-accent-contrast hover:bg-accent-hover";

  return (
    <ReadySubmit
      className={`${className} inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:opacity-60`}
      disabled={disabled}
      type="submit"
    >
      {icon}
      {children}
    </ReadySubmit>
  );
};

const Alert = ({ children, tone }: { children: ReactNode; tone: "error" | "success" }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const alert = ref.current;
    if (!alert) return;
    alert.focus({ preventScroll: true });
    const bounds = alert.getBoundingClientRect();
    if (bounds.top < 96 || bounds.bottom > window.innerHeight) {
      alert.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [children]);
  return (
    <div
      ref={ref}
      role={tone === "error" ? "alert" : "status"}
      aria-atomic="true"
      tabIndex={-1}
      className={
        tone === "error"
          ? "border-error text-error scroll-mt-24 rounded-lg border bg-red-50 p-4 text-sm font-bold"
          : "text-success scroll-mt-24 rounded-lg border border-green-200 bg-green-50 p-4 text-sm font-bold"
      }
    >
      {children}
    </div>
  );
};

const TableHeader = ({ children }: { children: ReactNode }) => {
  return <th className="px-4 py-3 font-bold">{children}</th>;
};

const TableCell = ({ children, label }: { children: ReactNode; label: string }) => {
  return <td className="px-4 py-4 text-sm" data-label={label}><div>{children}</div></td>;
};

const getNullableFormValue = (formData: FormData, name: string): string | null => {
  const value = formData.get(name);

  if (typeof value !== "string") {
    return null;
  }

  const trimmedValue = value.trim();

  return trimmedValue ? trimmedValue : null;
};

const getRequiredFormValue = (formData: FormData, name: string): string => {
  return getNullableFormValue(formData, name) ?? "";
};

const formatDate = (value?: string | null): string => {
  if (!value) {
    return "-";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
};

const getPaymentUrl = (
  payment: AdminOrderDetailResponse["payment"] | PaymentDetailResponse,
): string => {
  if (payment && "payment_url" in payment) {
    return payment.payment_url ?? "-";
  }

  return "-";
};

const getPaymentCreatedAt = (
  payment: AdminOrderDetailResponse["payment"] | PaymentDetailResponse,
): string | null => {
  if (payment && "created_at" in payment) {
    return payment.created_at ?? null;
  }

  return null;
};

const getPaymentUpdatedAt = (
  payment: AdminOrderDetailResponse["payment"] | PaymentDetailResponse,
): string | null => {
  if (payment && "updated_at" in payment) {
    return payment.updated_at ?? null;
  }

  return null;
};

const formatQuantity = (value: string): string => {
  const amount = Number(value);

  if (!Number.isFinite(amount)) {
    return value;
  }

  return new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 3,
  }).format(amount);
};

const formatDeliveryAddress = (order: AdminOrderDetailResponse): string => {
  if (!order.address) {
    return "-";
  }

  return [
    order.address.city,
    order.address.street,
    order.address.house,
    order.address.building ? `корп. ${order.address.building}` : null,
    order.address.apartment ? `кв. ${order.address.apartment}` : null,
    order.address.entrance ? `подъезд ${order.address.entrance}` : null,
    order.address.floor ? `этаж ${order.address.floor}` : null,
    order.address.intercom ? `домофон ${order.address.intercom}` : null,
    order.address.comment,
  ]
    .filter(Boolean)
    .join(", ");
};

const formatPickupPoint = (order: AdminOrderDetailResponse): string => {
  if (!order.pickup_point) {
    return "-";
  }

  return `${order.pickup_point.name}, ${order.pickup_point.city}, ${order.pickup_point.address}`;
};

function ItemPhoto({ src }: { src: string | null | undefined }) {
  return src ? (
    <span className="size-12 shrink-0 overflow-hidden rounded-xl bg-bg-secondary p-1">
      <Thumbnail src={src} size={48} fit="contain">{null}</Thumbnail>
    </span>
  ) : null;
}
