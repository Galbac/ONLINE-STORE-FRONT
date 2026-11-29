"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Banknote,
  ChevronRight,
  CreditCard,
  Headphones,
  RefreshCcw,
  RotateCcw,
  Search,
  SearchX,
  ShoppingBag,
  Sparkles,
  Store,
  Truck,
  X,
} from "lucide-react";
import { authApi } from "@/entities/auth";
import { orderApi, type OrderShortResponse, type ProfileOrderListParams } from "@/entities/order";
import { isApiErrorStatus, extractErrorMessage } from "@/shared/api";
import { cn, ROUTES } from "@/shared/config";
import { notifyCartChanged } from "@/shared/lib/cart-events";
import { toPriceFormat, formatPaymentStatus, formatPaymentMethod, formatDeliveryType, ORDER_STATUS_LABELS } from "@/shared/lib/format";
import {
  Container,
  getStoredAccessToken,
  getStoredRefreshToken,
  storeAuthTokens,
} from "@/shared/ui";
import { Select } from "@/shared/ui/select";
import { CancelOrderModal } from "./CancelOrderModal";

interface ProfileOrdersViewProps {
  initialOrders: {
    items: OrderShortResponse[];
  };
}

type OrderFilter = "all" | "pending_payment" | "new" | "processing" | "completed" | "cancelled";

interface FilterOption {
  label: string;
  value: OrderFilter;
}

const filterOptions: FilterOption[] = [
  { label: "Все заказы", value: "all" },
  { label: "К оплате", value: "pending_payment" },
  { label: "Новые", value: "new" },
  { label: "В обработке", value: "processing" },
  { label: "Выполненные", value: "completed" },
  { label: "Отмененные", value: "cancelled" },
];

export const ProfileOrdersView = ({ initialOrders }: ProfileOrdersViewProps) => {
  const [orders, setOrders] = useState<OrderShortResponse[]>(initialOrders.items);
  const [isLoading, setIsLoading] = useState<boolean>(initialOrders.items.length === 0);
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();
  const activeFilter = filterOptions.find(option => option.value === searchParams.get("status"))?.value ?? "all";
  const rawSearch = searchParams.get("q") ?? "";
  const [searchNumber, setSearchNumber] = useState(rawSearch);
  const requestedPeriod = searchParams.get("period") ?? "all";
  const datePeriod = ["month", "3months", "year"].includes(requestedPeriod) ? requestedPeriod : "all";
  const requestedPage = Number(searchParams.get("page") || 1);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 100000000 ? requestedPage : 1;
  const [total, setTotal] = useState(0);
  const [statusCounts, setStatusCounts] = useState<Record<string, number> | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const pages = Math.ceil(total / 20);
  const updateQuery = useCallback((changes: Record<string, string | null>, replace = false): void => {
    const params = new URLSearchParams(queryString);
    for (const [key, value] of Object.entries(changes)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const url = `/profile/orders${params.size ? `?${params}` : ""}`;
    if (replace) router.replace(url, { scroll: false });
    else router.push(url, { scroll: false });
  }, [queryString, router]);
  const setActiveFilter = (filter: OrderFilter): void => updateQuery({ status: filter === "all" ? null : filter, page: null });
  const setDatePeriod = (period: string): void => updateQuery({ period: period === "all" ? null : period, page: null });
  useEffect(() => setSearchNumber(rawSearch), [rawSearch]);
  useEffect(() => {
    if (searchNumber === rawSearch) return;
    const timer = window.setTimeout(() => updateQuery({ q: searchNumber.trim() || null, page: null }), 300);
    return () => window.clearTimeout(timer);
  }, [searchNumber, rawSearch, updateQuery]);
  const requestParams = useMemo<ProfileOrderListParams>(() => {
    const days = datePeriod === "month" ? 30 : datePeriod === "3months" ? 90 : 365;
    return {
      limit: 20,
      offset: (page - 1) * 20,
      q: rawSearch || null,
      status_group: activeFilter === "all" ? null : activeFilter,
      date_from: datePeriod === "all" ? null : new Date(Date.now() - days * 86400000).toISOString().slice(0, 10),
    };
  }, [activeFilter, datePeriod, page, rawSearch]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingOrderId, setPendingOrderId] = useState<number | null>(null);
  const [orderToCancel, setOrderToCancel] = useState<OrderShortResponse | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    let isMounted = true;

    const loadOrders = async (): Promise<void> => {
      setIsLoading(true);
      setErrorMessage(null);
      let accessToken = getStoredAccessToken();

      // Автоматическое обновление токена, если access_token истек
      if (!accessToken) {
        const refreshToken = getStoredRefreshToken();
        if (refreshToken) {
          try {
            const refreshRes = await authApi.refresh({ refresh_token: refreshToken });
            if (refreshRes.access_token) {
              storeAuthTokens({
                accessToken: refreshRes.access_token,
                refreshToken: refreshRes.refresh_token,
              });
              accessToken = refreshRes.access_token;
            }
          } catch {
            // refresh не удался
          }
        }
      }

      if (!accessToken) {
        if (isMounted) {
          setIsLoading(false);
        }
        return;
      }

      try {
        const response = await orderApi.getProfileOrders(requestParams, accessToken);

        if (isMounted) {
          setOrders(response.items);
          setTotal(response.total);
          setStatusCounts(response.status_counts ?? null);
          if (response.total > 0 && (page - 1) * 20 >= response.total) updateQuery({ page: String(Math.ceil(response.total / 20)) }, true);
          setIsLoading(false);
        }
      } catch (err: unknown) {
        if (!isMounted) {
          return;
        }

        // При 401 пробуем повторить через refresh token
        if (isApiErrorStatus(err, 401)) {
          const refreshToken = getStoredRefreshToken();
          if (refreshToken) {
            try {
              const refreshRes = await authApi.refresh({ refresh_token: refreshToken });
              if (refreshRes.access_token) {
                storeAuthTokens({
                  accessToken: refreshRes.access_token,
                  refreshToken: refreshRes.refresh_token,
                });
                const retryResponse = await orderApi.getProfileOrders(
                  requestParams,
                  refreshRes.access_token,
                );
                if (isMounted) {
                  setOrders(retryResponse.items);
                  setTotal(retryResponse.total);
                  setStatusCounts(retryResponse.status_counts ?? null);
                  setIsLoading(false);
                  return;
                }
              }
            } catch {
              // Keep the session on temporary connection failures.
            }
          }
        }

        if (isMounted) {
          setOrders([]);
          setErrorMessage(extractErrorMessage(err, "Не удалось загрузить заказы."));
          setIsLoading(false);
        }
      }
    };

    void loadOrders();

    return () => {
      isMounted = false;
    };
  }, [requestParams, reloadKey, page, updateQuery]);

  // Динамические счетчики для каждого таба
  const counts = useMemo(() => Object.fromEntries(filterOptions.map(option => [
    option.value,
    Object.entries(statusCounts ?? {}).reduce((count, [status, total]) => count + (matchesFilter(status, option.value) ? total : 0), 0),
  ])) as Record<OrderFilter, number>, [statusCounts]);
  const visibleOrders = orders;

  const handleRepeatOrder = (order: OrderShortResponse): void => {
    const accessToken = getStoredAccessToken();

    startTransition(async () => {
      try {
        setPendingOrderId(order.id);
        setErrorMessage(null);
        const response = await orderApi.repeatProfile(
          order.id,
          { replace_cart: false },
          accessToken,
        );
        const warningText =
          response.warnings.length > 0
            ? ` Добавлено с предупреждениями: ${response.warnings.length}.`
            : "";

        notifyCartChanged({ itemsCount: response.cart.items.length });
        setStatusMessage(`${response.message}${warningText} Товары добавлены в корзину.`);
      } catch (err: unknown) {
        setStatusMessage(null);
        setErrorMessage(
          extractErrorMessage(err, "Не удалось повторить заказ. Возможно, товары недоступны."),
        );
      } finally {
        setPendingOrderId(null);
      }
    });
  };

  const handleCancelOrder = (order: OrderShortResponse): void => {
    if (!canCustomerCancelOrder(order)) return;
    setOrderToCancel(order);
  };

  const confirmCancelOrder = (): void => {
    if (!orderToCancel) return;
    const order = orderToCancel;
    startTransition(async () => {
      try {
        setPendingOrderId(order.id);
        setErrorMessage(null);
        setStatusMessage(null);
        const response = await orderApi.cancel(
          order.id,
          { reason: "Отмена покупателем из личного кабинета" },
          getStoredAccessToken(),
        );
        setOrders((currentOrders) =>
          currentOrders.map((currentOrder) =>
            currentOrder.id === order.id
              ? { ...currentOrder, status: response.order.status }
              : currentOrder,
          ),
        );
        setStatusMessage(response.message);
        setReloadKey(current => current + 1);
        setOrderToCancel(null);
      } catch (err: unknown) {
        setErrorMessage(
          extractErrorMessage(
            err,
            "Не удалось отменить заказ. Возможно, его статус уже изменился.",
          ),
        );
        setOrderToCancel(null);
      } finally {
        setPendingOrderId(null);
      }
    });
  };

  const handleResetFilters = (): void => {
    setSearchNumber("");
    router.push("/profile/orders", { scroll: false });
  };

  return (
    <main className="bg-bg-primary min-h-[70vh]">
      <Container className="py-6 md:py-8">
        {/* Хлебные крошки: Мои заказы */}
        <nav className="text-text-secondary mb-6 flex flex-wrap items-center gap-2 text-sm">
          <Link className="hover:text-accent-primary transition-colors" href={ROUTES.HOME}>
            Главная
          </Link>
          <span>/</span>
          <Link className="hover:text-accent-primary transition-colors" href={ROUTES.PROFILE}>
            Профиль
          </Link>
          <span>/</span>
          <span className="font-semibold text-slate-800">Мои заказы</span>
        </nav>

        <section className="mb-8">
          <h1 className="text-text-primary text-3xl font-black tracking-tight md:text-4xl">
            Мои заказы
          </h1>
          <p className="text-text-secondary mt-1 text-sm">
            История покупок, отслеживание курьера и повтор заказов
          </p>
        </section>

        {/* 1. Табы статусов располагаются НАД строкой поиска */}
        <div className="mb-5 flex [scrollbar-width:none] gap-2.5 overflow-x-auto pb-1 [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          {filterOptions.map((option) => {
            const count = counts[option.value];
            const isActive = activeFilter === option.value;
            const isPendingPaymentTab = option.value === "pending_payment";
            return (
              <button
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold whitespace-nowrap transition-all",
                  isActive
                    ? isPendingPaymentTab
                      ? "bg-amber-600 text-white shadow-sm shadow-amber-600/20"
                      : "bg-emerald-700 text-white shadow-sm shadow-emerald-700/20"
                    : isPendingPaymentTab && count > 0
                      ? "border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900",
                )}
                key={option.value}
                type="button"
                aria-pressed={isActive}
                onClick={() => setActiveFilter(option.value)}
              >
                <span>{option.label}</span>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-black",
                    isActive
                      ? "bg-white/20 text-white"
                      : isPendingPaymentTab && count > 0
                        ? "bg-amber-200 text-amber-900"
                        : "bg-slate-200 text-slate-700",
                  )}
                >
                  {statusCounts === null ? "—" : count}
                </span>
              </button>
            );
          })}
        </div>

        {/* 2. Сгруппированный flex-тулбар: Поиск с кнопкой очистки и выбор периода */}
        <div className="mb-5 flex flex-col items-stretch gap-3 sm:mb-8 sm:flex-row sm:items-center">
          <div className="relative w-full min-w-0 flex-1">
            <Search
              className="absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-400"
              size={16}
            />
            <input
              type="text"
              aria-label="Поиск по номеру заказа"
              placeholder="Поиск по номеру заказа (#123)..."
              value={searchNumber}
              onChange={(e) => setSearchNumber(e.target.value)}
              className="h-11 w-full rounded-xl border border-slate-200 bg-white pr-9 pl-10 text-xs font-semibold text-slate-800 shadow-2xs outline-none placeholder:text-slate-400 focus:border-emerald-500"
            />
            {searchNumber ? (
              <button
                type="button"
                onClick={() => setSearchNumber("")}
                className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer p-0.5 text-slate-400 hover:text-slate-600"
                title="Очистить поиск"
              >
                <X size={14} />
              </button>
            ) : null}
          </div>

          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
            <span className="text-xs font-semibold whitespace-nowrap text-slate-500">Период:</span>
            <Select
              value={datePeriod}
              onChange={setDatePeriod}
              label="Период заказов"
              className="flex-1 sm:w-52"
              options={[
                { value: "all", label: "За всё время" },
                { value: "month", label: "За последний месяц" },
                { value: "3months", label: "За 3 месяца" },
                { value: "year", label: "За последний год" },
              ]}
            />
          </div>
        </div>

        {errorMessage ? (
          <div>
            <StatusPanel tone="error" text={errorMessage} />
            <button type="button" className="mb-5 min-h-11 rounded-xl border px-4 text-sm font-semibold" aria-label="Повторить загрузку заказов" onClick={() => setReloadKey(current => current + 1)}>Повторить</button>
          </div>
        ) : statusMessage ? (
          <StatusPanel tone="success" text={statusMessage} />
        ) : null}

        {/* 3. Список заказов, скелетоны загрузки или разделенные Empty States */}
        <section className="space-y-5">
          {isLoading ? (
            <OrdersLoadingSkeleton />
          ) : visibleOrders.length > 0 ? (
            visibleOrders.map((order) => (
              <OrderCard
                isPending={isPending && pendingOrderId === order.id}
                key={order.id}
                order={order}
                onCancel={handleCancelOrder}
                onRepeat={handleRepeatOrder}
              />
            ))
          ) : errorMessage ? null : counts.all === 0 ? (
            <EmptyOrdersFirstTime />
          ) : (
            <EmptyOrdersFiltered onReset={handleResetFilters} />
          )}
          {!isLoading && !errorMessage && pages > 1 && (
            <nav aria-label="Страницы заказов" className="flex flex-wrap items-center justify-between gap-3 pt-4 text-sm">
              <button type="button" disabled={page <= 1} aria-label="Предыдущая страница заказов" className="min-h-11 rounded-xl border px-4 disabled:opacity-50" onClick={() => updateQuery({ page: page === 2 ? null : String(page - 1) })}>Назад</button>
              <p role="status">Страница {page} из {pages} · Всего {total}</p>
              <button type="button" disabled={page >= pages} aria-label="Следующая страница заказов" className="min-h-11 rounded-xl border px-4 disabled:opacity-50" onClick={() => updateQuery({ page: String(page + 1) })}>Далее</button>
            </nav>
          )}
        </section>

        {/* 4. Компактный сервисный inline-блок поддержки */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4.5 shadow-2xs">
          <div className="flex items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <Headphones size={18} />
            </span>
            <div>
              <p className="text-xs font-bold text-slate-800">
                Не нашли нужный заказ или возникли вопросы?
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Наша служба заботы о клиентах всегда на связи и готова оперативно помочь
              </p>
            </div>
          </div>
          <Link
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200/80 bg-slate-100 px-4 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-200 active:scale-95"
            href={ROUTES.FEEDBACK}
          >
            <span>Связаться с поддержкой</span>
          </Link>
        </div>
        {orderToCancel ? (
          <CancelOrderModal
            orderNumber={orderToCancel.order_number}
            isPending={isPending && pendingOrderId === orderToCancel.id}
            onClose={() => setOrderToCancel(null)}
            onConfirm={confirmCancelOrder}
          />
        ) : null}
      </Container>
    </main>
  );
};

const OrdersLoadingSkeleton = () => {
  return (
    <div className="animate-pulse space-y-5">
      {[1, 2, 3].map((i) => (
        <div
          key={i}
          className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs md:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="space-y-2">
              <div className="h-5 w-32 rounded-lg bg-slate-200" />
              <div className="h-3 w-40 rounded-md bg-slate-100" />
            </div>
            <div className="flex items-center gap-3">
              <div className="h-7 w-28 rounded-xl bg-slate-200" />
              <div className="h-7 w-24 rounded-lg bg-slate-200" />
            </div>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div className="h-12 rounded-xl bg-slate-100" />
            <div className="h-12 rounded-xl bg-slate-100" />
            <div className="h-12 rounded-xl bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
};

interface OrderCardProps {
  isPending: boolean;
  onCancel: (order: OrderShortResponse) => void;
  onRepeat: (order: OrderShortResponse) => void;
  order: OrderShortResponse;
}

const ORDER_STATUS_STEPS = [
  { key: "new", label: "Принят" },
  { key: "confirmed", label: "Подтвержден" },
  { key: "assembling", label: "Сборка" },
  { key: "in_delivery", label: "В пути" },
  { key: "delivered", label: "Доставлен" },
] as const;

const getStatusStepIndex = (status: string, deliveryType?: string | null): number => {
  const normalized = status.toLowerCase();
  if (normalized === "delivered" || normalized === "completed" || normalized === "done") return 4;
  if (normalized === "assembled" && deliveryType === "pickup") return 3;
  if (["in_delivery", "delivering", "ready_for_pickup"].includes(normalized)) return 3;
  if (["assembling", "processing", "assembled"].includes(normalized)) return 2;
  if (normalized === "confirmed") return 1;
  return 0;
};

const OrderStatusStepper = ({ order }: { order: OrderShortResponse }) => {
  const steps = order.delivery_type === "pickup"
    ? ORDER_STATUS_STEPS.map((step, i) => ({ ...step, label: i === 3 ? "Готов к выдаче" : i === 4 ? "Получен" : step.label }))
    : ORDER_STATUS_STEPS;
  const normalized = order.status.toLowerCase();
  const isCancelled = normalized === "cancelled" || normalized === "canceled";

  if (normalized === "pending_payment") {
    return (
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-t border-amber-200/80 border-slate-100 bg-amber-50/80 px-3.5 py-2.5 pt-3 text-xs text-amber-900">
        <span className="flex items-center gap-1.5 font-bold">
          <CreditCard size={15} className="shrink-0 text-amber-600" />
          Заказ ожидает оплаты онлайн
        </span>
        <Link
          href={ROUTES.PROFILE_ORDER(order.id)}
          className="inline-flex items-center gap-1 font-extrabold text-amber-700 hover:text-amber-900 hover:underline"
        >
          <span>Оплатить заказ</span>
          <ChevronRight size={13} />
        </Link>
      </div>
    );
  }

  if (isCancelled) {
    return (
      <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700">
        Заказ отменен
      </div>
    );
  }

  const currentIdx = getStatusStepIndex(order.status, order.delivery_type);
  const description = currentIdx === 4
    ? order.delivery_type === "pickup" ? "Заказ получен" : "Заказ успешно доставлен"
    : currentIdx === 3
      ? order.delivery_type === "pickup" ? "Заказ готов к выдаче в магазине" : "Курьер в пути"
      : normalized === "assembled"
        ? "Заказ собран и ожидает курьера"
        : normalized === "confirmed"
          ? "Заказ подтверждён, готовимся к сборке"
          : currentIdx === 2
            ? "Собираем ваш заказ"
            : normalized === "awaiting_confirmation"
              ? "Ожидаем подтверждения магазина"
              : "Заказ принят магазином";

  return (
    <div className="mt-4 border-t border-slate-100 pt-4">
      <div className="relative flex items-center justify-between">
        <div className="absolute top-1/2 right-3 left-3 -z-0 h-0.5 -translate-y-1/2 bg-slate-200" />
        <div
          className="absolute top-1/2 left-3 -z-0 h-0.5 -translate-y-1/2 bg-emerald-600 transition-all duration-300"
          style={{ width: `${(currentIdx / (ORDER_STATUS_STEPS.length - 1)) * 100}%` }}
        />
        {steps.map((step, idx) => {
          const isPassed = idx <= currentIdx;
          const isCurrent = idx === currentIdx;
          return (
            <div key={step.key} className="relative z-10 flex flex-col items-center">
              <div
                className={cn(
                  "flex size-6 items-center justify-center rounded-full text-[10px] font-bold transition",
                  isPassed
                    ? "bg-emerald-600 text-white shadow-xs"
                    : "border-2 border-slate-200 bg-white text-slate-400",
                  isCurrent && "ring-3 ring-emerald-500/20",
                )}
              >
                {idx + 1}
              </div>
              <span
                className={cn(
                  "mt-1 text-[10px] font-semibold whitespace-nowrap",
                  isPassed ? "text-slate-800" : "text-slate-400",
                )}
              >
                {step.label}
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-3 text-[11px]">
        <span className="font-medium text-slate-500">
          {description}
        </span>
        <span className="shrink-0 font-bold text-emerald-700">
          {currentIdx < 4 ? `Шаг ${currentIdx + 1} из 5` : "Завершен"}
        </span>
      </div>
    </div>
  );
};

const OrderCard = ({ isPending, onCancel, onRepeat, order }: OrderCardProps) => {
  const DeliveryIcon = order.delivery_type === "pickup" ? Store : Truck;
  const PaymentIcon =
    order.payment_method === "cash" || order.payment_method === "on_delivery"
      ? Banknote
      : CreditCard;
  const status = getStatusMeta(order.status);
  const isPendingPayment = order.status === "pending_payment";

  return (
    <article className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:border-slate-300 md:p-6">
      <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,0.7fr)_minmax(0,0.55fr)_minmax(0,1fr)_minmax(0,1fr)_190px] xl:items-center">
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <p className="text-text-secondary text-[10px] font-semibold tracking-wider uppercase sm:text-xs">
            № заказа
          </p>
          <p className="text-text-primary mt-1 text-base font-black break-words sm:text-lg">
            {order.order_number}
          </p>
          <time className="mt-1.5 block text-xs text-slate-400" suppressHydrationWarning>
            {formatDateTime(order.created_at)}
          </time>
        </div>

        <div>
          <p className="text-text-secondary text-[10px] font-semibold tracking-wider uppercase sm:text-xs">
            Статус
          </p>
          <span
            className={cn(
              "mt-2 inline-flex rounded-xl px-3 py-1 text-xs font-bold",
              status.className,
            )}
            role="status"
            aria-label="Статус заказа"
          >
            {status.label}
          </span>
        </div>

        <div>
          <p className="text-text-secondary text-[10px] font-semibold tracking-wider uppercase sm:text-xs">
            Сумма
          </p>
          <p className="mt-1 text-base font-black text-slate-900 sm:text-lg">
            {toPriceFormat(order.final_price)}
          </p>
        </div>

        <div>
          <p className="text-text-secondary text-[10px] font-semibold tracking-wider uppercase sm:text-xs">
            Получение
          </p>
          <div className="mt-2 flex items-start gap-2.5">
            <DeliveryIcon className="mt-0.5 shrink-0 text-emerald-600" size={18} />
            <div>
              <p className="text-xs font-bold text-slate-800">
                {formatDeliveryType(order.delivery_type)}
              </p>
              <p className="mt-0.5 text-xs text-slate-400">{formatItemsCount(order.items_count)}</p>
            </div>
          </div>
        </div>

        <div>
          <p className="text-text-secondary text-[10px] font-semibold tracking-wider uppercase sm:text-xs">
            Оплата
          </p>
          <div className="mt-2 flex items-start gap-2.5">
            <PaymentIcon className="mt-0.5 shrink-0 text-emerald-600" size={18} />
            <div>
              <p className="text-xs font-bold text-slate-800">
                {formatPaymentMethod(order.payment_method)}
              </p>
              <p className="mt-0.5 text-xs text-slate-400">
                {formatPaymentStatus(order.payment_status)}
              </p>
            </div>
          </div>
        </div>

        {/* Кнопки действий */}
        <div className="col-span-2 grid grid-cols-2 gap-2 sm:col-span-3 sm:grid-cols-3 xl:col-span-1 xl:grid-cols-1">
          {isPendingPayment ? (
            <Link
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-bold text-white shadow-xs transition hover:bg-amber-600 active:scale-95"
              href={ROUTES.PROFILE_ORDER(order.id)}
            >
              <CreditCard size={14} />
              <span>Оплатить заказ</span>
            </Link>
          ) : (
            <button
              type="button"
              className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800 active:scale-95 disabled:opacity-60"
              disabled={isPending}
              onClick={() => onRepeat(order)}
            >
              <RefreshCcw size={14} className={isPending ? "animate-spin" : ""} />
              <span>{isPending ? "Повторяем..." : "Повторить заказ"}</span>
            </button>
          )}
          {canCustomerCancelOrder(order) ? (
            <button
              type="button"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-white px-4 text-xs font-bold text-rose-700 shadow-2xs transition hover:bg-rose-50 disabled:opacity-60"
              disabled={isPending}
              onClick={() => onCancel(order)}
            >
              <X size={14} />
              {isPending ? "Отменяем..." : "Отменить заказ"}
            </button>
          ) : null}
          <Link
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200/80 bg-slate-100 px-4 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-200 active:scale-95"
            href={ROUTES.PROFILE_ORDER(order.id)}
          >
            <span>Подробнее</span>
            <ChevronRight size={15} />
          </Link>
        </div>
      </div>
      <OrderStatusStepper order={order} />
    </article>
  );
};

const canCustomerCancelOrder = (order: OrderShortResponse): boolean => {
  const allowedStatuses = ["new", "pending_payment", "confirmed", "awaiting_confirmation"];
  const unpaidStatuses = ["paid", "succeeded", "success"];
  return (
    allowedStatuses.includes(order.status.toLowerCase()) &&
    !unpaidStatuses.includes((order.payment_status ?? "").toLowerCase())
  );
};

interface StatusPanelProps {
  text: string;
  tone: "error" | "success";
}

const StatusPanel = ({ text, tone }: StatusPanelProps) => {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "mb-5 rounded-2xl border px-4.5 py-3.5 text-xs font-bold shadow-2xs",
        tone === "error" && "border-rose-200 bg-rose-50 text-rose-700",
        tone === "success" && "border-emerald-200 bg-emerald-50 text-emerald-800",
      )}
    >
      {text}
    </div>
  );
};

/**
 * 1. Empty State для случая, когда у пользователя ВООБЩЕ нет заказов (total === 0)
 */
const EmptyOrdersFirstTime = () => {
  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-8 text-center shadow-sm sm:p-12">
      <span className="mx-auto flex size-18 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 shadow-xs">
        <ShoppingBag size={34} />
      </span>
      <h2 className="mt-6 text-2xl font-bold text-slate-900">У вас пока нет заказов</h2>
      <p className="mx-auto mt-2.5 max-w-md text-sm leading-relaxed text-slate-500">
        Свежие фермерские продукты, натуральное мясо Халяль и отборные овощи ждут вас в нашем
        каталоге.
      </p>

      {/* Промокод на первый заказ */}
      <div className="mx-auto mt-5 inline-flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-2.5 text-xs text-emerald-900 shadow-2xs">
        <Sparkles size={16} className="shrink-0 text-emerald-700" />
        <span>
          Промокод на первый заказ:{" "}
          <strong className="font-black tracking-wider text-emerald-800">ПЕРВЫЙ</strong> (-10% от 1
          000 ₽)
        </span>
      </div>

      <div className="mt-7">
        <Link
          className="inline-flex h-12 items-center justify-center rounded-xl bg-emerald-700 px-6 text-sm font-bold text-white shadow-sm shadow-emerald-700/20 transition hover:bg-emerald-800 active:scale-95"
          href={ROUTES.CATALOG}
        >
          Перейти в каталог
        </Link>
      </div>
    </section>
  );
};

/**
 * 2. Empty State для случая, когда заказы есть, но фильтр вернул 0
 */
interface EmptyOrdersFilteredProps {
  onReset: () => void;
}

const EmptyOrdersFiltered = ({ onReset }: EmptyOrdersFilteredProps) => {
  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-8 text-center shadow-sm sm:p-12">
      <span className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 shadow-2xs">
        <SearchX size={30} />
      </span>
      <h2 className="mt-5 text-xl font-bold text-slate-900">Заказы не найдены</h2>
      <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-500">
        В выбранном статусе или за указанный период заказов не обнаружено. Измените параметры поиска
        или сбросьте фильтры.
      </p>
      <div className="mt-7">
        <button
          type="button"
          onClick={onReset}
          className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200/70 bg-slate-100 px-6 text-sm font-bold text-slate-700 shadow-2xs transition hover:bg-slate-200 active:scale-95"
        >
          <RotateCcw size={16} />
          <span>Сбросить фильтры</span>
        </button>
      </div>
    </section>
  );
};

const matchesFilter = (status: string, filter: OrderFilter): boolean => {
  const normalizedStatus = status.toLowerCase();

  if (filter === "all") {
    return true;
  }

  if (filter === "pending_payment") {
    return normalizedStatus === "pending_payment";
  }

  if (filter === "new") {
    return ["new", "created", "pending", "pending_payment"].includes(normalizedStatus);
  }

  if (filter === "processing") {
    return ["processing", "assembling", "assembled", "ready_for_pickup", "confirmed", "awaiting_confirmation", "in_delivery", "delivering"].includes(normalizedStatus);
  }

  if (filter === "completed") {
    return ["delivered", "completed", "done"].includes(normalizedStatus);
  }

  return ["cancelled", "canceled"].includes(normalizedStatus);
};

const getStatusMeta = (status: string): { className: string; label: string } => {
  const normalizedStatus = status.toLowerCase();
  const label = ORDER_STATUS_LABELS[normalizedStatus];

  if (normalizedStatus === "pending_payment") {
    return {
      className: "bg-amber-100 text-amber-900 border border-amber-300",
      label: "Ожидает оплаты",
    };
  }

  if (["delivered", "completed", "done"].includes(normalizedStatus)) {
    return {
      className: "bg-emerald-100 text-emerald-800",
      label: label ?? "Доставлен",
    };
  }

  if (["processing", "assembling", "assembled", "ready_for_pickup", "confirmed", "awaiting_confirmation", "in_delivery", "delivering"].includes(normalizedStatus)) {
    return {
      className: "bg-blue-100 text-blue-800",
      label: label ?? "В обработке",
    };
  }

  if (["cancelled", "canceled"].includes(normalizedStatus)) {
    return {
      className: "bg-slate-100 text-slate-600",
      label: label ?? "Отменен",
    };
  }

  return {
    className: "bg-amber-100 text-amber-800",
    label: label ?? "Новый",
  };
};

const formatItemsCount = (itemsCount?: number): string => {
  if (!itemsCount) {
    return "Состав заказа";
  }

  return `${itemsCount} ${getPlural(itemsCount, ["позиция", "позиции", "позиций"])}`;
};

const getPlural = (value: number, variants: [string, string, string]): string => {
  const absoluteValue = Math.abs(value);
  const lastDigit = absoluteValue % 10;
  const lastTwoDigits = absoluteValue % 100;

  if (lastTwoDigits >= 11 && lastTwoDigits <= 14) {
    return variants[2];
  }

  if (lastDigit === 1) {
    return variants[0];
  }

  if (lastDigit >= 2 && lastDigit <= 4) {
    return variants[1];
  }

  return variants[2];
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
