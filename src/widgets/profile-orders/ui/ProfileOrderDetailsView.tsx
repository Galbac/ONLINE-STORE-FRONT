"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { confirmAction } from "@/shared/ui/action-dialog";
import { useModalFocus } from "@/shared/lib/useModalFocus";
import Image from "next/image";
import Link from "next/link";
import {
  CreditCard,
  ExternalLink,
  Info,
  Receipt,
  RefreshCcw,
  Store,
  Tag,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import {
  formatRepeatOrderMessage,
  orderApi,
  type OrderDetailResponse,
  type OrderItemResponse,
  type OrderReceiptResponse,
  type OrderStatusResponse,
  type OrderTrackingResponse,
} from "@/entities/order";
import { paymentApi, RefundHistory, type PaymentDetailResponse } from "@/entities/payment";
import { extractErrorMessage } from "@/shared/api";
import { cn, ROUTES } from "@/shared/config";
import { formatPaymentMethod, isCancelledWithoutPayment, ORDER_STATUS_LABELS, toPriceFormat } from "@/shared/lib/format";
import { useCartStore } from "@/entities/cart";
import { useStoreBranch } from "@/entities/delivery";
import { Button, Container, getStoredAccessToken } from "@/shared/ui";
import { OrderTrackingTimeline } from "@/widgets/order-tracking";
import { OrderCourierTips } from "./OrderCourierTips";
import { CancelOrderModal } from "./CancelOrderModal";

interface ProfileOrderDetailsViewProps {
  initialOrder: OrderDetailResponse;
  initialPayment: PaymentDetailResponse | null;
  initialPaymentUnavailable?: boolean;
  initialStatus: OrderStatusResponse;
  initialTracking?: OrderTrackingResponse | null;
}

export const ProfileOrderDetailsView = ({
  initialOrder,
  initialPayment,
  initialPaymentUnavailable = false,
  initialStatus,
  initialTracking = null,
}: ProfileOrderDetailsViewProps) => {
  const [order, setOrder] = useState<OrderDetailResponse>(initialOrder);
  const [orderStatus, setOrderStatus] = useState<OrderStatusResponse>(initialStatus);
  const [cancelPolicy, setCancelPolicy] = useState(initialTracking);
  const [payment, setPayment] = useState<PaymentDetailResponse | null>(initialPayment);
  const [paymentUnavailable, setPaymentUnavailable] = useState(initialPaymentUnavailable);
  const paymentInfoRef = useRef<HTMLDivElement>(null);
  const paymentRetried = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<OrderReceiptResponse | null>(null);
  const receiptTriggerRef = useRef<HTMLButtonElement | null>(null);
  const receiptDialogRef = useModalFocus<HTMLElement>(receipt !== null, () => setReceipt(null), true, receiptTriggerRef);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    "cancel-order" | "cancel-payment" | "confirm-payment" | "create-payment" | "load-payment" | "receipt" | "repeat" | null
  >(null);
  const [isPending, startTransition] = useTransition();
  const statusMeta = getStatusMeta(orderStatus.status || order.status);
  const supportUrl = `${ROUTES.FEEDBACK}?order_id=${order.id}`;
  const paymentStatus = ["refunded", "partial_refunded", "refund_pending"].includes(order.payment_status ?? "") ||
    ["cancelled", "failed"].includes(payment?.status ?? "")
    ? order.payment_status
    : payment?.status ?? order.payment_status ?? order.payment?.status ?? null;
  const cancelledWithoutPayment = isCancelledWithoutPayment(orderStatus.status || order.status, paymentStatus);
  const hasActivePayment = payment ? isPaymentCancelable(payment.status) : false;
  const canConfirmPayment =
    !paymentUnavailable &&
    order.payment?.can_confirm === true && payment?.id === order.payment.id &&
    payment.order_id === order.id && payment.currency === "RUB" &&
    ["pending_payment", "new"].includes(orderStatus.status || order.status) &&
    ["authorized", "waiting_for_capture"].includes(payment.status) &&
    ["authorized", "waiting_for_capture"].includes(orderStatus.payment_status ?? order.payment_status ?? "") &&
    Number(payment.amount) > 0 && Number(payment.amount) === Number(order.final_price) &&
    Number(payment.amount) === Number(order.payment.amount);
  const canCancelOrder =
    !paymentUnavailable &&
    !hasActivePayment &&
    (cancelPolicy?.current_status === (orderStatus.status || order.status)
      ? cancelPolicy.cancel_allowed_by_status ?? isOrderCancelable(orderStatus.status || order.status)
      : cancelPolicy?.cancel_allowed_by_status !== false && isOrderCancelable(orderStatus.status || order.status)) &&
    !["paid", "succeeded", "success", "partial_refunded", "authorized", "waiting_for_capture"].includes((paymentStatus ?? "").toLowerCase());
  const canCancelPayment = !paymentUnavailable && hasActivePayment && payment &&
    order.payment?.id === payment.id && order.payment.can_cancel === true &&
    payment.order_id === order.id && Number(payment.amount) > 0 &&
    Number(payment.amount) === Number(order.payment.amount) &&
    ["pending_payment", "new", "confirmed", "awaiting_confirmation"].includes(orderStatus.status || order.status);
  const canPayOrder =
    !paymentUnavailable &&
    ["online", "sbp"].includes((order.payment_method ?? "").toLowerCase()) &&
    ["pending_payment", "new"].includes((orderStatus.status || order.status).toLowerCase()) &&
    !["paid", "succeeded", "success", "refunded", "partial_refunded", "refund_pending", "authorized", "waiting_for_capture"].includes((paymentStatus ?? "").toLowerCase());

  useEffect(() => {
    if (isCancelModalOpen && !canCancelOrder) setIsCancelModalOpen(false);
  }, [isCancelModalOpen, canCancelOrder]);

  useEffect(() => {
    if (!paymentUnavailable && paymentRetried.current) {
      paymentInfoRef.current?.focus();
      paymentRetried.current = false;
    }
  }, [paymentUnavailable]);

  const refreshOrder = useCallback(async (tracking: OrderTrackingResponse, signal: AbortSignal, force = false) => {
    if (signal.aborted) return;
    setCancelPolicy(tracking);
    if (!force && tracking.current_status === orderStatus.status && tracking.payment_status === orderStatus.payment_status) return;
    const token = getStoredAccessToken();
    if (!token) return;
    const [currentOrder, currentStatus] = await Promise.all([
      orderApi.getById(order.id, token),
      orderApi.getStatus(order.id, token),
    ]);
    if (signal.aborted || token !== getStoredAccessToken()) return;
    const summary = currentOrder.payment;
    const needsPayment = summary && (force || payment?.id !== summary.id || payment?.status !== summary.status);
    const detail = needsPayment ? await paymentApi.getById(summary.id, token).catch(() => null) : null;
    if (signal.aborted || token !== getStoredAccessToken()) return;
    setOrder(currentOrder);
    setOrderStatus(currentStatus);
    if (!summary || needsPayment) {
      setPayment(detail);
      setPaymentUnavailable(Boolean(summary && !detail));
    }
  }, [order.id, orderStatus.status, orderStatus.payment_status, payment?.id, payment?.status]);

  const handleReloadPayment = (): void => {
    const paymentId = order.payment?.id ?? payment?.id;
    if (!paymentId || isPending) return;
    paymentRetried.current = true;
    startTransition(async () => {
      setPendingAction("load-payment");
      try {
        const accessToken = getStoredAccessToken();
        const currentPayment = await paymentApi.getById(paymentId, accessToken);
        const [currentOrder, currentStatus] = await Promise.all([
          orderApi.getById(order.id, accessToken),
          orderApi.getStatus(order.id, accessToken),
        ]);
        setPayment(currentPayment);
        setOrder(currentOrder);
        setOrderStatus(currentStatus);
        setPaymentUnavailable(false);
      } catch {
        setPaymentUnavailable(true);
      } finally {
        setPendingAction(null);
      }
    });
  };

  const handlePayOrder = (): void => {
    startTransition(async () => {
      try {
        setPendingAction("create-payment");
        setErrorMessage(null);
        const response = await paymentApi.create({ order_id: order.id });
        const isPaid = ["paid", "succeeded", "success"].includes(response.status);
        if (isPaid || ["authorized", "waiting_for_capture"].includes(response.status)) {
          const status = isPaid ? "paid" : response.status;
          const nextStatus = isPaid && order.status === "pending_payment" ? "new" : order.status;
          const currentPayment = { ...response, status, payment_url: null, updated_at: response.created_at };
          setPayment(currentPayment);
          setOrder((current) => ({
            ...current,
            payment: currentPayment,
            payment_status: status,
            status: nextStatus,
          }));
          setOrderStatus((current) => ({
            ...current,
            payment_status: status,
            status: nextStatus,
            status_label: getStatusMeta(nextStatus).label,
          }));
          setMessage(isPaid ? "Оплата успешно проведена." : "Средства зарезервированы.");
          if (!isPaid) {
            const summary = await orderApi.getById(order.id, getStoredAccessToken()).catch(() => null);
            if (summary?.payment?.id === response.id) setOrder(summary);
            else setPaymentUnavailable(true);
          }
          return;
        }
        if (!response.payment_url) {
          throw new Error("Платёжная система не вернула ссылку для оплаты. Попробуйте позже.");
        }
        window.location.assign(response.payment_url);
      } catch (err: unknown) {
        setMessage(null);
        setErrorMessage(extractErrorMessage(err, "Не удалось создать платёж. Попробуйте позже."));
      } finally {
        setPendingAction(null);
      }
    });
  };

  const handleRepeatOrder = (): void => {
    const accessToken = getStoredAccessToken();

    startTransition(async () => {
      try {
        setPendingAction("repeat");
        setErrorMessage(null);
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const previous = useCartStore.getState().cart;
        const response = await orderApi.repeat(order.id, { replace_cart: false }, accessToken);
        if (storeId !== useStoreBranch.getState().selectedStore?.id) return;
        useCartStore.getState().setCart(response.cart, previous);
        setMessage(formatRepeatOrderMessage(response));
      } catch (err: unknown) {
        setMessage(null);
        setErrorMessage(
          extractErrorMessage(err, "Не удалось повторить заказ. Возможно, товары недоступны."),
        );
      } finally {
        setPendingAction(null);
      }
    });
  };

  const handleOpenReceipt = (): void => {
    startTransition(async () => {
      try {
        setPendingAction("receipt");
        setErrorMessage(null);
        const response = await orderApi.getReceipt(order.id);
        setReceipt(response);
      } catch (err: unknown) {
        setMessage(null);
        setErrorMessage(extractErrorMessage(err, "Не удалось загрузить чек. Попробуйте ещё раз."));
      } finally {
        setPendingAction(null);
      }
    });
  };

  const handleCancelOrder = (): void => {
    if (!canCancelOrder || isPending) return;
    const accessToken = getStoredAccessToken();

    startTransition(async () => {
      try {
        setPendingAction("cancel-order");
        setErrorMessage(null);
        const response = await orderApi.cancel(
          order.id,
          { reason: "Отмена покупателем из личного кабинета" },
          accessToken,
        );
        const nextStatus = response.order.status;

        setOrder((currentOrder) => ({
          ...currentOrder,
          payment_status: response.order.payment_status ?? currentOrder.payment_status ?? null,
          status: nextStatus,
          updated_at: response.order.cancelled_at ?? currentOrder.updated_at,
        }));
        setOrderStatus((currentStatus) => ({
          ...currentStatus,
          payment_status: response.order.payment_status ?? currentStatus.payment_status ?? null,
          status: nextStatus,
          status_label: getStatusMeta(nextStatus).label,
          updated_at: response.order.cancelled_at ?? currentStatus.updated_at,
        }));
        setMessage(response.message);
      } catch (err: unknown) {
        setMessage(null);
        setErrorMessage(
          extractErrorMessage(err, "Не удалось отменить заказ. Возможно, статус уже изменился."),
        );
      } finally {
        setIsCancelModalOpen(false);
        setPendingAction(null);
      }
    });
  };

  const handleConfirmPayment = async (): Promise<void> => {
    if (!canConfirmPayment || !payment || isPending) return;
    const token = getStoredAccessToken();
    const accepted = await confirmAction(
      `Списать ${toPriceFormat(payment.amount)}?\nЗаказ ${order.order_number}. Деньги спишутся из ранее зарезервированной суммы.`,
    );
    if (!accepted || token !== getStoredAccessToken()) return;
    startTransition(async () => {
      setPendingAction("confirm-payment");
      try {
        setErrorMessage(null);
        setMessage(null);
        // При потере ответа сверяем статус, второй запрос на списание не отправляем.
        await paymentApi.confirm(payment.id, { amount: payment.amount }, token).catch(() => null);
        if (token !== getStoredAccessToken()) return;
        const current = await paymentApi.getById(payment.id, token);
        const [details, status] = await Promise.all([
          orderApi.getById(order.id, token),
          orderApi.getStatus(order.id, token),
        ]);
        if (token !== getStoredAccessToken()) return;
        setPayment(current);
        setOrder(details);
        setOrderStatus(status);
        if (current.status === "paid") {
          setMessage("Оплата получена. Заказ передан магазину.");
        } else {
          setErrorMessage("Списание пока не подтверждено. Проверьте статус платежа перед повторной попыткой.");
        }
      } catch {
        setPaymentUnavailable(true);
        setErrorMessage("Не удалось проверить списание. Обновите сведения об оплате.");
      } finally {
        setPendingAction(null);
      }
    });
  };

  const handleCancelPayment = async (): Promise<void> => {
    if (!canCancelPayment || !payment || isPending) return;
    const token = getStoredAccessToken();
    const accepted = await confirmAction(
      `Отменить платёж на ${toPriceFormat(payment.amount)}?\nЗаказ ${order.order_number} сохранится. Его можно будет оплатить заново или отменить отдельно.`,
      { cancel: "Оставить", accept: "Отменить платёж" },
    );
    if (!accepted || token !== getStoredAccessToken()) return;

    startTransition(async () => {
      setPendingAction("cancel-payment");
      setErrorMessage(null);
      setMessage(null);
      try {
        const latest = await orderApi.getById(order.id, token);
        if (token !== getStoredAccessToken()) return;
        const attempt = latest.payment;
        const unchanged = attempt?.can_cancel === true && attempt.id === payment.id &&
          attempt.status === payment.status && Number(attempt.amount) === Number(payment.amount);
        if (unchanged) {
          await paymentApi.cancel(payment.id, { reason: "Отмена покупателем из личного кабинета" }, token)
            .catch(() => null);
          if (token !== getStoredAccessToken()) return;
        }
        const current = attempt ? await paymentApi.getById(attempt.id, token) : null;
        const [details, status] = await Promise.all([
          orderApi.getById(order.id, token),
          orderApi.getStatus(order.id, token),
        ]);
        if (token !== getStoredAccessToken()) return;
        setOrder(details);
        setOrderStatus(status);
        const samePayment = current && current.id === details.payment?.id && current.order_id === order.id;
        setPayment(samePayment ? current : null);
        setPaymentUnavailable(!samePayment && Boolean(details.payment));
        if (samePayment && current.id === payment.id && current.status === "cancelled") {
          const result = unchanged ? "Платёж отменён" : "Платёж уже отменён";
          setMessage(`${result}. Заказ ${order.order_number} сохранён.`);
        } else if (!unchanged) {
          setMessage("Статус платежа изменился. Отмену не отправили.");
        } else {
          setErrorMessage("Отмена не подтверждена. Проверьте статус платежа.");
        }
      } catch {
        if (token !== getStoredAccessToken()) return;
        setPaymentUnavailable(true);
        setErrorMessage("Не удалось проверить отмену. Обновите сведения об оплате.");
      } finally {
        setPendingAction(null);
      }
    });
  };

  return (
    <main className="bg-bg-primary min-h-[70vh]">
      <Container className="py-6 md:py-8">
        <nav className="text-text-secondary mb-9 flex flex-wrap items-center gap-2 text-sm">
          <Link className="hover:text-accent-primary" href={ROUTES.HOME} prefetch={false}>
            Главная
          </Link>
          <span>/</span>
          <Link className="hover:text-accent-primary" href={ROUTES.PROFILE}>
            Профиль
          </Link>
          <span>/</span>
          <Link className="hover:text-accent-primary" href={ROUTES.PROFILE_ORDERS}>
            Мои заказы
          </Link>
          <span>/</span>
          <span>Заказ {order.order_number}</span>
        </nav>

        <section className="mb-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div>
            <h1 className="text-text-primary text-3xl font-bold break-words md:text-5xl">
              Заказ N°{order.order_number}
            </h1>
            <p className="text-text-secondary mt-4">{formatDateTime(order.created_at)}</p>
          </div>
          <div className="flex flex-wrap gap-2 lg:justify-end">
            {!cancelledWithoutPayment && (
              <Button
                type="button"
                disabled={isPending}
                onClick={(event) => {
                  receiptTriggerRef.current = event.currentTarget;
                  handleOpenReceipt();
                }}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 shadow-xs transition hover:bg-slate-50 active:scale-95"
              >
                <Receipt size={16} className="text-emerald-600" />
                {pendingAction === "receipt" ? "Загружаем чек…" : "Чек 54-ФЗ"}
              </Button>
            )}
            <Button
              className="gap-2"
              disabled={isPending}
              variant="secondary"
              onClick={handleRepeatOrder}
            >
              <RefreshCcw size={18} />
              {pendingAction === "repeat" ? "Повторяем..." : "Повторить заказ"}
            </Button>
            {canCancelOrder ? (
              <Button
                className="gap-2 border-red-200 bg-white text-red-600 hover:bg-red-50"
                disabled={isPending}
                variant="secondary"
                onClick={() => setIsCancelModalOpen(true)}
              >
                <Trash2 size={18} />
                {pendingAction === "cancel-order" ? "Отменяем..." : "Отменить заказ"}
              </Button>
            ) : null}
          </div>
        </section>

        <div className="mb-8 flex flex-wrap items-center gap-4">
          <span
            role="status"
            aria-label="Статус заказа"
            className={cn(
              "inline-flex rounded-lg px-4 py-2 text-sm font-bold",
              statusMeta.className,
            )}
          >
            {orderStatus.status_label && orderStatus.status_label !== orderStatus.status
              ? orderStatus.status_label
              : statusMeta.label}
          </span>
          <span className="text-text-secondary text-sm">
            Обновлен {formatDateTime(orderStatus.updated_at || order.updated_at)}
          </span>
        </div>

        {errorMessage ? (
          <StatusPanel text={errorMessage} tone="error" />
        ) : message ? (
          <StatusPanel text={message} tone="success" />
        ) : null}

        {canConfirmPayment && payment ? (
          <section className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
            <div className="min-w-0 flex-1 basis-64 text-emerald-950">
              <h2 className="font-bold">Подтвердите списание</h2>
              <p className="mt-1 text-sm">Банк уже зарезервировал деньги. После подтверждения магазин начнёт сборку.</p>
            </div>
            <Button className="w-full bg-emerald-700 text-white hover:bg-emerald-800 sm:w-auto" disabled={isPending} onClick={handleConfirmPayment}>
              {pendingAction === "confirm-payment" ? "Подтверждаем…" : `Подтвердить списание · ${toPriceFormat(payment.amount)}`}
            </Button>
          </section>
        ) : null}

        <div className="mb-8">
          <OrderTrackingTimeline
            initialTracking={initialTracking}
            orderId={order.id}
            onUpdate={refreshOrder}
            paused={pendingAction !== null}
          />
        </div>

        {order.status === "delivered" ? <OrderCourierTips orderId={order.id} /> : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_440px]">
          <section className="border-border rounded-lg border bg-white shadow-[0_12px_34px_rgb(20_28_18/0.05)]">
            <div className="border-border border-b p-5 md:p-7">
              <h2 className="text-text-primary text-xl font-bold">Товары</h2>
            </div>
            <div className="divide-border divide-y">
              {order.items.length > 0 ? (
                order.items.map((item) => (
                  <OrderItemRow item={item} key={item.id ?? item.product_id} />
                ))
              ) : (
                <div className="text-text-secondary p-7 text-sm">
                  Состав заказа не передан backend.
                </div>
              )}
            </div>
            <OrderSummary order={order} />
          </section>

          <aside className="space-y-5">
            <InfoCard icon={Tag} title="Промокод">
              {Number(order.promo_discount_amount) > 0 ? (
                <DetailRow
                  label="Скидка по промокоду"
                  tone="success"
                  value={`-${toPriceFormat(order.promo_discount_amount)}`}
                />
              ) : (
                <p className="text-text-secondary text-sm">Промокод не применялся</p>
              )}
            </InfoCard>

            <InfoCard icon={order.delivery_type === "pickup" ? Store : Truck} title="Доставка">
              <div className="space-y-3">
                <p className="text-text-primary font-semibold">
                  {formatDeliveryType(order.delivery_type)}
                </p>
              <p className="text-text-secondary text-sm leading-6 [overflow-wrap:anywhere]">{formatDestination(order)}</p>
                <DetailRow label="Дата получения" value={order.delivery_date
                  ? new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", dateStyle: "long" }).format(new Date(order.delivery_date))
                  : "Не выбрана"} />
                <DetailRow label="Время получения" value={order.delivery_time_slot_label ?? (order.delivery_time_slot_id ? `Интервал №${order.delivery_time_slot_id}` : "Не выбрано")} />
                {order.comment ? (
                  <p className="text-text-secondary text-sm leading-6">{order.comment}</p>
                ) : null}
                <p className="text-text-primary font-bold">{toPriceFormat(order.delivery_price)}</p>
              </div>
            </InfoCard>

            <InfoCard icon={CreditCard} title="Оплата">
              <div ref={paymentInfoRef} tabIndex={-1} role="group" aria-label="Сведения об оплате" className="space-y-4">
                {paymentUnavailable ? (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">
                    <p>Не удалось загрузить сведения об оплате. Показано сохранённое состояние заказа.</p>
                    <Button
                      className="mt-3"
                      disabled={isPending}
                      onClick={handleReloadPayment}
                      variant="secondary"
                    >
                      {pendingAction === "load-payment" ? "Загружаем…" : "Повторить загрузку оплаты"}
                    </Button>
                  </div>
                ) : null}
                <div className="flex items-start justify-between gap-3">
                  <span>
                    <span className="text-text-primary block font-semibold">
                      {formatPaymentMethod(order.payment_method)}
                    </span>
                    {order.payment?.provider && !payment && (
                      <span className="mt-1 block text-sm text-text-secondary">{formatPaymentProvider(order.payment.provider)}</span>
                    )}
                  </span>
                  <span
                    className={cn(
                      "rounded-lg px-3 py-1 text-xs font-bold",
                      cancelledWithoutPayment ? "bg-slate-100 text-slate-700" : getPaymentStatusClass(paymentStatus),
                    )}
                  >
                    {cancelledWithoutPayment ? "Оплата не требуется" : formatPaymentStatus(paymentStatus)}
                  </span>
                </div>


                {canPayOrder ? (
                  payment?.payment_url && payment.id === order.payment?.id && payment.status === "pending" ? (
                    <a
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 text-sm font-bold text-white shadow-xs transition hover:bg-amber-600"
                      href={payment.payment_url}
                    >
                      <CreditCard size={17} />
                      Перейти к оплате
                    </a>
                  ) : (
                    <Button
                      className="w-full gap-2 bg-amber-500 text-white hover:bg-amber-600"
                      disabled={isPending}
                      onClick={handlePayOrder}
                    >
                      <CreditCard size={17} />
                      {pendingAction === "create-payment" ? "Создаём платёж..." : "Оплатить заказ"}
                    </Button>
                  )
                ) : null}

                <div className="border-border space-y-3 border-t pt-4">
                  <DetailRow label="Сумма заказа" value={toPriceFormat(order.subtotal)} />
                  <DetailRow
                    label="Скидки"
                    tone="danger"
                    value={toPriceFormat(-getTotalDiscount(order) || 0)}
                  />
                  {order.points_spent ? (
                    <DetailRow label="Оплата бонусами" value={`-${toPriceFormat(order.points_spent)}`} />
                  ) : null}
                  <DetailRow label="Доставка" value={toPriceFormat(order.delivery_price)} />
                  <DetailRow
                    label="Итого по заказу"
                    strong
                    value={toPriceFormat(order.final_price)}
                  />
                </div>
                <RefundHistory payment={order.payment} />

                {hasActivePayment ? (
                  <p className="text-text-secondary text-sm">
                    {canCancelPayment
                      ? "Для отмены заказа сначала отмените активный платёж."
                      : "Чтобы уточнить возможность отмены платежа, обратитесь в поддержку."}
                  </p>
                ) : null}

                {payment ? (
                  <div className="border-border space-y-3 border-t pt-4">
                    <p className="text-text-primary font-bold">Платёж</p>
                    <DetailRow label="№ платежа" value={`PAY-${payment.id}`} />
                    <DetailRow label="Статус платежа" value={formatPaymentStatus(payment.status)} />
                    <DetailRow label="Провайдер" value={formatPaymentProvider(payment.provider)} />
                    <DetailRow
                      label={payment.paid_at ? "Дата оплаты" : "Дата создания"}
                      value={formatDateTime(payment.paid_at ?? payment.created_at)}
                    />
                    {canCancelPayment ? (
                      <Button
                        className="mt-2 w-full gap-2 border-red-200 bg-white text-red-600 hover:bg-red-50"
                        disabled={isPending}
                        variant="secondary"
                        onClick={handleCancelPayment}
                      >
                        <Trash2 size={18} />
                        {pendingAction === "cancel-payment" ? "Отменяем…" : "Отменить платёж"}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </InfoCard>
          </aside>
        </div>

        <section className="border-success/20 bg-bg-secondary mt-8 flex flex-col gap-4 rounded-lg border p-5 sm:flex-row sm:items-center sm:justify-between sm:p-7">
          <div className="flex gap-4">
            <span className="bg-accent-primary text-accent-contrast grid size-12 shrink-0 place-items-center rounded-full">
              <Info size={26} />
            </span>
            <div>
              <p className="text-text-primary font-bold">Нужна помощь с заказом?</p>
              <p className="text-text-secondary mt-2 text-sm leading-6">
                Если у вас возникли вопросы по заказу, свяжитесь с нашей службой поддержки.
              </p>
            </div>
          </div>
          <Link
            className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200/80 bg-slate-100 px-4 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-200 active:scale-95"
            href={supportUrl}
          >
            Связаться с поддержкой
          </Link>
        </section>

        {receipt ? (
          <div
            className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-5"
            onClick={() => setReceipt(null)}
          >
            <section
              ref={receiptDialogRef}
              aria-labelledby="order-receipt-title"
              aria-modal="true"
              className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-7"
              onClick={(event) => event.stopPropagation()}
              role="dialog"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 id="order-receipt-title" className="text-text-primary text-xl font-bold">
                    {receipt.available ? "Фискальный чек 54-ФЗ" : "Фискальный чек недоступен"}
                  </h2>
                  <p className="text-text-secondary mt-1 text-sm">Заказ №{receipt.order_number}</p>
                </div>
                <button
                  aria-label="Закрыть чек"
                  className="text-text-secondary hover:bg-bg-secondary rounded-lg p-2"
                  onClick={() => setReceipt(null)}
                  type="button"
                >
                  <X size={18} />
                </button>
              </div>

              {!receipt.available ? (
                <div className="mt-5 space-y-4">
                  <p className="text-text-secondary bg-bg-secondary rounded-xl p-4 text-sm leading-6">
                    {receipt.message}
                  </p>
                  <Link
                    href={`${supportUrl}&topic=receipt`}
                    className="bg-accent-primary text-accent-contrast flex min-h-12 items-center justify-center rounded-xl px-4 text-sm font-semibold transition active:scale-95"
                  >
                    Спросить о чеке
                  </Link>
                </div>
              ) : (
                <>
                  <div className="border-border mt-5 space-y-3 border-y py-4">
                    {receipt.items.length > 0 ? (
                      receipt.items.map((item, index) => (
                        <div
                          className="flex justify-between gap-4 text-sm"
                          key={`${item.name}-${index}`}
                        >
                          <div className="min-w-0">
                            <p className="text-text-primary font-medium">{item.name}</p>
                            <p className="text-text-secondary mt-1">
                              {formatQuantity(item.quantity)} × {toPriceFormat(item.price)}
                            </p>
                          </div>
                          <p className="text-text-primary shrink-0 font-semibold">
                            {toPriceFormat(item.total_amount)}
                          </p>
                        </div>
                      ))
                    ) : (
                      <p className="text-text-secondary text-sm">Состав чека пока не передан.</p>
                    )}
                  </div>

                  <div className="text-text-secondary mt-4 space-y-2 text-sm">
                    {receipt.fiscal_number ? (
                      <p>Фискальный номер: {receipt.fiscal_number}</p>
                    ) : null}
                    {receipt.issued_at ? (
                      <p>Дата выдачи: {formatDateTime(receipt.issued_at)}</p>
                    ) : null}
                    {receipt.total_amount ? (
                      <p className="text-text-primary flex justify-between pt-2 text-base font-bold">
                        <span>Итого</span>
                        <span>{toPriceFormat(receipt.total_amount)}</span>
                      </p>
                    ) : null}
                  </div>

                  {receipt.receipt_url ? (
                    <a
                      className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white transition hover:bg-emerald-800"
                      href={receipt.receipt_url}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      <ExternalLink size={16} />
                      Открыть чек на сайте ОФД
                    </a>
                  ) : null}
                </>
              )}
            </section>
          </div>
        ) : null}
        {isCancelModalOpen && canCancelOrder ? (
          <CancelOrderModal
            orderNumber={order.order_number}
            isPending={pendingAction === "cancel-order"}
            onClose={() => setIsCancelModalOpen(false)}
            onConfirm={handleCancelOrder}
          />
        ) : null}
      </Container>
    </main>
  );
};

interface OrderItemRowProps {
  item: OrderItemResponse;
}

const OrderItemRow = ({ item }: OrderItemRowProps) => {
  const [hasError, setHasError] = useState(false);

  return (
    <div className="grid grid-cols-[56px_minmax(0,1fr)] gap-3 p-4 sm:p-5 sm:grid-cols-[64px_minmax(0,1fr)_auto] sm:items-center md:p-7">
      <Link
        className="group/img relative flex size-14 sm:size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50 shadow-2xs transition hover:opacity-90"
        href={ROUTES.PRODUCT(item.product_slug)}
        prefetch={false}
      >
        {item.preview_image_url && !hasError ? (
          <Image
            alt={item.product_name}
            className="h-full w-full object-cover transition-transform duration-300 group-hover/img:scale-105"
            height={64}
            unoptimized
            src={item.preview_image_url}
            width={64}
            onError={() => setHasError(true)}
          />
        ) : (
          <span className="grid size-full place-items-center bg-emerald-50 text-sm font-bold text-emerald-800">
            {getProductMark(item.product_name)}
          </span>
        )}
      </Link>
      <div>
        <Link
          className="text-text-primary hover:text-accent-primary font-bold transition"
          href={ROUTES.PRODUCT(item.product_slug)}
          prefetch={false}
        >
          {item.product_name}
        </Link>
        <p className="text-text-secondary mt-2 text-sm">{formatUnit(item)}</p>
      </div>
      <div className="col-start-2 flex flex-wrap items-center justify-between gap-2 sm:col-start-auto sm:grid sm:grid-cols-2 sm:gap-5 sm:min-w-48">
        <span className="text-text-secondary text-sm">
          {formatQuantity(item.quantity)} x {toPriceFormat(item.price)}
        </span>
        <span className="text-text-primary text-right text-lg font-bold">
          {toPriceFormat(item.final_price)}
        </span>
      </div>
    </div>
  );
};

interface OrderSummaryProps {
  order: OrderDetailResponse;
}

const OrderSummary = ({ order }: OrderSummaryProps) => {
  return (
    <div className="border-border border-t p-5 md:p-7">
      <div className="space-y-4">
        <DetailRow label={`Товары (${order.items.length})`} value={toPriceFormat(order.subtotal)} />
        <DetailRow
          label="Скидка"
          tone="danger"
          value={toPriceFormat(-Number(order.discount_amount) || 0)}
        />
        <DetailRow
          label="Промокод"
          tone="success"
          value={
            Number(order.promo_discount_amount) > 0
              ? `-${toPriceFormat(order.promo_discount_amount)}`
              : "Не применен"
          }
        />
        {order.points_spent ? (
          <DetailRow label="Оплата бонусами" tone="success" value={`-${toPriceFormat(order.points_spent)}`} />
        ) : null}
        <DetailRow label="Доставка" value={toPriceFormat(order.delivery_price)} />
      </div>
      <div className="border-border mt-5 flex items-center justify-between border-t pt-5">
        <span className="text-text-primary text-xl font-bold">Итого</span>
        <span className="text-text-primary text-2xl font-bold">
          {toPriceFormat(order.final_price)}
        </span>
      </div>
    </div>
  );
};

interface DetailRowProps {
  label: string;
  strong?: boolean;
  tone?: "danger" | "success";
  value: string;
}

const DetailRow = ({ label, strong = false, tone, value }: DetailRowProps) => {
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <span className="text-text-secondary">{label}</span>
      <span
        className={cn(
          "text-right",
          strong ? "text-text-primary text-base font-bold" : "text-text-primary font-medium",
          tone === "danger" && "text-error",
          tone === "success" && "text-accent-primary",
        )}
      >
        {value}
      </span>
    </div>
  );
};

interface InfoCardProps {
  children: React.ReactNode;
  icon: React.ComponentType<{ className?: string; size?: number }>;
  title: string;
}

const InfoCard = ({ children, icon: Icon, title }: InfoCardProps) => {
  return (
    <section className="border-border rounded-lg border bg-white p-5 shadow-[0_12px_34px_rgb(20_28_18/0.05)] md:p-7">
      <div className="mb-5 flex items-center gap-4">
        <Icon className="text-accent-primary shrink-0" size={24} />
        <h2 className="text-text-primary text-lg font-bold">{title}</h2>
      </div>
      {children}
    </section>
  );
};

interface StatusPanelProps {
  text: string;
  tone: "error" | "success";
}

const StatusPanel = ({ text, tone }: StatusPanelProps) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    panel.focus({ preventScroll: true });
    const bounds = panel.getBoundingClientRect();
    const headerHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--store-header-height")) || 144;
    if (bounds.top < headerHeight + 16 || bounds.bottom > window.innerHeight) {
      panel.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [text]);
  return (
    <div
      ref={ref}
      role={tone === "error" ? "alert" : "status"}
      aria-atomic="true"
      tabIndex={-1}
      className={cn(
        "mb-5 scroll-mt-[calc(var(--store-header-height,144px)+16px)] rounded-lg border px-5 py-4 text-sm font-bold whitespace-pre-line [overflow-wrap:anywhere]",
        tone === "error" && "text-error border-red-100 bg-red-50",
        tone === "success" && "bg-bg-hover text-accent-primary border-green-100",
      )}
    >
      {text}
    </div>
  );
};

const isOrderCancelable = (status: string): boolean => {
  return [
    "new",
    "created",
    "pending_payment",
    "confirmed",
    "awaiting_confirmation",
  ].includes(status.toLowerCase());
};

const isPaymentCancelable = (status: string): boolean => {
  return ["pending", "waiting_for_capture", "authorized"].includes(status.toLowerCase());
};

const getStatusMeta = (status: string): { className: string; label: string } => {
  const normalizedStatus = status.toLowerCase();
  const label = ORDER_STATUS_LABELS[normalizedStatus];

  if (["delivered", "completed", "done"].includes(normalizedStatus)) {
    return {
      className: "bg-green-100 text-accent-primary",
      label: label ?? "Доставлен",
    };
  }

  if (["processing", "in_progress", "paid", "assembling", "assembled", "ready_for_pickup", "confirmed", "awaiting_confirmation", "in_delivery", "delivering"].includes(normalizedStatus)) {
    return {
      className: "bg-blue-100 text-blue-700",
      label: label ?? "В обработке",
    };
  }

  if (["cancelled", "canceled"].includes(normalizedStatus)) {
    return {
      className: "bg-bg-secondary text-text-secondary",
      label: label ?? "Отменен",
    };
  }

  return {
    className: "bg-yellow-100 text-yellow-700",
    label: label ?? "Новый",
  };
};

const getPaymentStatusClass = (status?: string | null): string => {
  const normalizedStatus = status?.toLowerCase();

  if (normalizedStatus === "paid" || normalizedStatus === "success") {
    return "bg-green-100 text-accent-primary";
  }

  if (normalizedStatus === "failed" || normalizedStatus === "cancelled") {
    return "bg-red-50 text-error";
  }

  return "bg-yellow-100 text-yellow-700";
};

const getProductMark = (name: string): string => {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
};

const getTotalDiscount = (order: OrderDetailResponse): number => {
  return Number(order.discount_amount) + Number(order.promo_discount_amount);
};

const formatDestination = (order: OrderDetailResponse): string => {
  if (order.delivery_type === "pickup") {
    const point = order.pickup_point;
    return point ? [point.name, point.city, point.address].filter(Boolean).join(", ") : "Точка самовывоза не передана";
  }

  if (!order.address) {
    return "Адрес доставки не передан";
  }

  return [
    order.address.city,
    order.address.street,
    `д. ${order.address.house}`,
    order.address.building ? `корп. ${order.address.building}` : null,
    order.address.apartment ? `кв. ${order.address.apartment}` : null,
    order.address.entrance ? `подъезд ${order.address.entrance}` : null,
    order.address.floor ? `этаж ${order.address.floor}` : null,
    order.address.intercom ? `домофон ${order.address.intercom}` : null,
    order.address.comment,
  ].filter(Boolean).join(", ");
};

const formatDeliveryType = (deliveryType: string): string => {
  return deliveryType === "pickup" ? "Самовывоз" : "Доставка курьером";
};

const formatPaymentProvider = (provider: string): string => {
  if (provider === "online" || provider === "card") {
    return "Онлайн-эквайринг";
  }

  if (provider === "tbank") return "Т-Банк";
  if (provider === "yookassa") return "ЮKassa";
  if (provider === "robokassa") return "Робокасса";
  if (provider === "mock") return "Тестовый платёж";
  return provider;
};

const formatPaymentStatus = (paymentStatus?: string | null): string => {
  if (paymentStatus === "authorized" || paymentStatus === "waiting_for_capture") return "Средства зарезервированы";
  if (paymentStatus === "refund_pending") return "Возврат в обработке";
  if (paymentStatus === "refunded") return "Возвращён";
  if (paymentStatus === "partial_refunded") return "Частичный возврат";
  if (paymentStatus === "paid" || paymentStatus === "success" || paymentStatus === "succeeded") {
    return "Оплачено";
  }

  if (paymentStatus === "failed") {
    return "Ошибка оплаты";
  }

  if (paymentStatus === "cancelled" || paymentStatus === "canceled") {
    return "Отменён";
  }

  return "Ожидает оплаты";
};

const formatQuantity = (value: string): string => {
  const numberValue = Number(value);

  if (!Number.isFinite(numberValue)) {
    return value;
  }

  return numberValue.toLocaleString("ru-RU", { maximumFractionDigits: 3 });
};

const formatUnit = (item: OrderItemResponse): string => {
  return item.product_type === "weighted"
    ? item.unit
    : `${formatQuantity(item.quantity)} ${item.unit}`;
};

const formatDateTime = (value: string): string => {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
};
