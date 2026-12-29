"use client";

import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { toPageSize } from "@/shared/lib/pagination";
import { Pagination } from "@/shared/ui/pagination";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Package,
  PackageCheck,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Truck,
} from "lucide-react";
import {
  notificationApi,
  type NotificationListParams,
  type NotificationListResponse,
  type NotificationResponse,
} from "@/entities/notification";
import { cn, ROUTES } from "@/shared/config";
import { Button, Container, getStoredAccessToken } from "@/shared/ui";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { NotificationSoundControl } from "@/shared/ui/notification-sound";
import { extractErrorMessage } from "@/shared/api";

type NotificationFilter = "all" | "unread" | "order" | "payment" | "delivery";

interface FilterOption {
  label: string;
  value: NotificationFilter;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}

const filterOptions: FilterOption[] = [
  { label: "Все", value: "all", icon: Bell },
  { label: "Непрочитанные", value: "unread", icon: BellRing },
  { label: "Заказы", value: "order", icon: ShoppingBag },
  { label: "Оплата", value: "payment", icon: CreditCard },
  { label: "Доставка", value: "delivery", icon: Truck },
];

const emptyNotifications: NotificationListResponse = {
  items: [],
  total: 0,
  unread_count: 0,
  page: 1,
  limit: 10,
  pages: 0,
};

export const ProfileNotificationsView = () => {
  const notice = useSearchParams().get("notice");
  if (notice === null) return <NotificationList />;
  return <NotificationDetails key={notice} id={Number(notice)} />;
};

function NotificationDetails({ id }: { id: number }) {
  const [message, setMessage] = useState<NotificationResponse>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!Number.isSafeInteger(id) || id < 1) {
      setError("Некорректная ссылка на уведомление.");
      return;
    }
    let active = true;
    notificationApi.markAsRead(id, getStoredAccessToken()).then(item => {
      if (!active) return;
      setMessage(item);
      window.dispatchEvent(new CustomEvent("customer-notifications-changed"));
    }).catch(reason => {
      if (active) setError(extractErrorMessage(reason, "Не удалось открыть уведомление."));
    });
    return () => { active = false; };
  }, [id, retry]);

  return (
    <main className="bg-bg-primary min-h-[60vh]">
      <Container className="py-8">
        <Link href={ROUTES.PROFILE_NOTIFICATIONS} className="text-accent-primary inline-flex min-h-11 items-center gap-2 font-semibold">
          <ChevronRight size={18} className="rotate-180" /> Все уведомления
        </Link>
        {message ? (
          <article className="bg-bg-secondary mt-4 max-w-2xl space-y-4 rounded-2xl p-5 [overflow-wrap:anywhere] md:p-8">
            <BellRing size={28} className="text-accent-primary" />
            <h1 className="text-text-primary text-2xl font-bold">{message.title}</h1>
            <time dateTime={message.created_at} className="text-text-secondary block text-sm">{formatDateTime(message.created_at)}</time>
            <p className="whitespace-pre-wrap text-base leading-relaxed">{message.message}</p>
            {message.order_id && <Link className="text-accent-primary inline-flex min-h-11 items-center font-bold" href={"/profile/orders/" + message.order_id}>Открыть заказ <ChevronRight size={18} /></Link>}
          </article>
        ) : error ? (
          <div role="alert" className="mt-4 space-y-3">
            <p>{error}</p>
            <button type="button" className="text-accent-primary min-h-11 font-semibold" onClick={() => { setError(""); setRetry(value => value + 1); }}>Повторить</button>
          </div>
        ) : <p role="status">Открываем уведомление…</p>}
      </Container>
    </main>
  );
}

const NotificationList = () => {
  const [isMounted, setIsMounted] = useState(false);
  const [notifications, setNotifications] = useState<NotificationResponse[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeFilter = filterOptions.find(option => option.value === searchParams.get("filter"))?.value ?? "all";
  const limit = toPageSize(searchParams.get("limit"));
  const requestedPage = Number(searchParams.get("page") || 1);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const [pages, setPages] = useState(0);
  const [total, setTotal] = useState(0);
  const [retryCount, setRetryCount] = useState(0);
  useLiveReload("notifications", () => setRetryCount(value => value + 1));
  const changePage = useCallback((nextPage: number, filter = activeFilter, replace = false): void => {
    const params = new URLSearchParams(searchParams.toString());
    if (filter === "all") params.delete("filter");
    else params.set("filter", filter);
    if (nextPage === 1) params.delete("page");
    else params.set("page", String(nextPage));
    const href = `/profile/notifications${params.size ? `?${params}` : ""}`;
    if (replace) router.replace(href, { scroll: false });
    else router.push(href, { scroll: false });
  }, [activeFilter, router, searchParams]);
  const setActiveFilter = (filter: NotificationFilter): void => changePage(1, filter);
  const [pendingNotificationId, setPendingNotificationId] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isPending, startTransition] = useTransition();
  const isFirstLoad = useRef(true);
  const failedAutoReadIds = useRef<number[] | undefined>(undefined);

  const {
    feedback,
    togglePush,
    permission,
    isSubscribed,
    isLoading: isPushLoading,
    isTesting: isPushTesting,
    requestPermission,
    sendTestPush,
  } = usePushNotifications();

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    const accessToken = getStoredAccessToken();

    if (!accessToken) {
      setIsLoading(false);
      return;
    }

    let active = true;

    const loadNotifications = async (): Promise<void> => {
      let redirecting = false;
      try {
        setIsLoading(true);
        setErrorMessage(null);
        failedAutoReadIds.current = undefined;

        const params = { ...toNotificationParams(activeFilter, limit), page };
        let response = await notificationApi.getList(params, accessToken);
        if (!active) return;

        const autoRead = isFirstLoad.current && activeFilter === "all" && page === 1
          && response.total === response.items.length && response.unread_count > 0;
        isFirstLoad.current = false;
        if (autoRead) {
          const ids = response.items.filter(item => !item.is_read).map(item => item.id);
          if (ids.length > 0) {
            try {
              await notificationApi.markAllAsRead(accessToken, ids);
              window.dispatchEvent(new CustomEvent("customer-notifications-changed"));
            } catch (error: unknown) {
              if (!active) return;
              failedAutoReadIds.current = ids;
              setErrorMessage(extractErrorMessage(error, "Не удалось обновить статус уведомлений."));
            }
            if (!active) return;
            if (!failedAutoReadIds.current) response = await notificationApi.getList(params, accessToken);
          }
        }

        if (active) {
          const lastPage = Math.max(1, response.pages);
          if (page > lastPage) {
            changePage(lastPage, activeFilter, true);
            redirecting = true;
            return;
          }
          setNotifications(response.items);
          setUnreadCount(response.unread_count);
          setPages(response.pages);
          setTotal(response.total);
        }
      } catch (err: unknown) {
        if (active) {
          setNotifications(emptyNotifications.items);
          setUnreadCount(emptyNotifications.unread_count);
          setErrorMessage(extractErrorMessage(err, "Не удалось загрузить уведомления."));
        }
      } finally {
        if (active && !redirecting) {
          setIsLoading(false);
        }
      }
    };

    void loadNotifications();

    return () => {
      active = false;
    };
  }, [activeFilter, changePage, page, limit, retryCount]);

  const handleMarkAsRead = (notification: NotificationResponse): void => {
    const accessToken = getStoredAccessToken();

    startTransition(async () => {
      try {
        setPendingNotificationId(notification.id);
        failedAutoReadIds.current = undefined;
        setErrorMessage(null);
        const updatedNotification = await notificationApi.markAsRead(notification.id, accessToken);

        setNotifications((current) =>
          current.map((item) =>
            item.id === updatedNotification.id ? updatedNotification : item,
          ),
        );
        setUnreadCount((current) => Math.max(current - 1, 0));
        window.dispatchEvent(new CustomEvent("customer-notifications-changed"));
        setRetryCount((current) => current + 1);
      } catch (error: unknown) {
        setErrorMessage(extractErrorMessage(error, "Не удалось прочитать уведомление. Попробуйте снова."));
      } finally {
        setPendingNotificationId(null);
      }
    });
  };

  const handleMarkAllAsRead = (ids?: number[]) => {
    const accessToken = getStoredAccessToken();
    if (unreadCount === 0) return;

    startTransition(async () => {
      try {
        setErrorMessage(null);
        failedAutoReadIds.current = ids;
        await notificationApi.markAllAsRead(accessToken, ids);
        failedAutoReadIds.current = undefined;
        if (ids) {
          window.dispatchEvent(new CustomEvent("customer-notifications-changed"));
        } else {
          setNotifications((current) =>
            current.map((item) => item.is_read ? item : { ...item, is_read: true, read_at: new Date().toISOString() }),
          );
          setUnreadCount(0);
          window.dispatchEvent(new CustomEvent("customer-notifications-read"));
        }
        setRetryCount((current) => current + 1);
      } catch (error: unknown) {
        setErrorMessage(extractErrorMessage(error, "Не удалось прочитать все уведомления. Попробуйте снова."));
      }
    });
  };

  const isPushConnected = permission === "granted" && isSubscribed;
  const pushBannerMessage = isPushConnected
    ? "Уведомления о заказах и доставке включены на этом устройстве. Проверьте получение уведомлений с помощью кнопки ниже."
    : permission === "loading"
      ? "Проверяем настройки push-уведомлений на этом устройстве."
      : permission === "unsupported"
        ? "Этот браузер не поддерживает push-уведомления. На iPhone добавьте сайт на экран «Домой» и откройте его оттуда."
        : permission === "denied"
          ? "Разрешение заблокировано браузером. Разрешите уведомления для этого сайта в настройках браузера, затем вернитесь сюда."
          : permission === "granted"
            ? "Разрешение уже выдано. Включите уведомления, чтобы получать сообщения о заказах и доставке."
            : "Моментально узнавайте о статусе доставки, выезде курьера и персональных спецпредложениях.";

  return (
    <main className="bg-bg-primary min-h-[75vh] animate-in fade-in-0 duration-200">
      <Container className="py-6 md:py-8">
        {/* Хлебные крошки */}
        <nav aria-label="Навигация" className="text-text-secondary mb-6 flex flex-wrap items-center gap-2 text-sm">
          <Link className="hover:text-accent-primary transition-colors" href={ROUTES.HOME}>
            Главная
          </Link>
          <span aria-hidden="true">/</span>
          <Link className="hover:text-accent-primary transition-colors" href={ROUTES.PROFILE}>
            Профиль
          </Link>
          <span aria-hidden="true">/</span>
          <span className="text-text-primary font-medium" aria-current="page">Уведомления</span>
        </nav>

        {/* Заголовок страницы (H1) со счетчиком и действием */}
        <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between pb-4 border-b border-border/60">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-text-primary text-2xl sm:text-3xl md:text-4xl font-extrabold tracking-tight">
                Уведомления
              </h1>
              {isMounted && unreadCount > 0 && (
                <span
                  role="status"
                  aria-live="polite"
                  className="inline-flex items-center justify-center px-2.5 py-0.5 text-xs font-bold rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                >
                  {unreadCount} {unreadCount % 10 === 1 && unreadCount % 100 !== 11 ? "новое" : "новых"}
                </span>
              )}
            </div>
            <p className="text-text-secondary mt-1 text-sm sm:text-base">
              Заказы, оплата и доставка в одном списке.
            </p>
          </div>

          <div className="flex min-h-[44px] items-center gap-3 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => handleMarkAllAsRead()}
                disabled={isPending || isLoading || unreadCount === 0}
                className="disabled:cursor-default disabled:opacity-50 min-h-[44px] px-3 inline-flex items-center gap-2 text-sm font-semibold text-emerald-600 hover:text-emerald-700 transition-colors rounded-xl hover:bg-emerald-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <CheckCircle2 size={16} />
                <span>Прочитать все</span>
              </button>
          </div>
        </header>

        {/* Карточка сохраняет место при загрузке и изменении состояния подписки. */}
          <section
            aria-labelledby="push-banner-heading"
            className="mb-8 rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50/80 via-emerald-50/40 to-teal-50/30 p-4 sm:p-6 shadow-sm transition-all duration-300"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3.5">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md shadow-emerald-700/20">
                  <Smartphone size={22} />
                </span>
                <div className="min-h-[96px] sm:min-h-[72px]">
                  <h2
                    id="push-banner-heading"
                    className="text-base sm:text-lg font-bold text-slate-900 leading-snug"
                  >
                    {isPushConnected
                      ? "Push-уведомления включены"
                      : permission === "denied"
                      ? "Разрешите уведомления в браузере"
                      : permission === "unsupported"
                        ? "Push-уведомления недоступны"
                        : permission === "granted"
                          ? "Завершите подключение уведомлений"
                          : "Включите push-уведомления"}
                  </h2>
                  <p className="mt-0.5 text-xs sm:text-sm text-slate-600 max-w-xl">
                    {pushBannerMessage}
                  </p>
                </div>
              </div>

              <div className="flex min-h-[44px] items-center gap-2 pt-2 sm:pt-0 shrink-0 self-end sm:self-center">
                {(permission === "default" || permission === "granted" || permission === "loading") && (
                  <Button
                    onClick={isPushConnected ? sendTestPush : requestPermission}
                    disabled={isPushConnected ? isPushTesting : isPushLoading || permission === "loading"}
                    className="min-h-[44px] px-5 text-sm font-bold gap-2 shadow-sm shadow-emerald-700/20 bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    <BellRing size={16} />
                    <span>
                      {isPushConnected
                        ? isPushTesting ? "Отправка..." : "Проверить уведомления"
                        : isPushLoading
                        ? "Подключение..."
                        : permission === "granted"
                          ? "Завершить подключение"
                          : "Включить уведомления"}
                    </span>
                  </Button>
                )}
              </div>
            </div>
            <div className="mt-4 border-t border-emerald-200/60 pt-4">
              <NotificationSoundControl />
            </div>
          </section>

        {/* Группа табов с доступностью (ARIA tablist + горизонтальный скролл на мобильных) */}
        <div className="-mx-4 px-4 sm:mx-0 sm:px-0 mb-6 border-b border-border/60">
          <nav
            role="tablist"
            aria-label="Фильтры уведомлений"
            className="flex items-center gap-2 overflow-x-auto pb-3 scrollbar-none"
          >
            {filterOptions.map((option) => {
              const Icon = option.icon;
              const isActive = activeFilter === option.value;
              const showBadge = option.value === "unread" && isMounted && unreadCount > 0;

              return (
                <button
                  key={option.value}
                  id={`tab-${option.value}`}
                  role="tab"
                  type="button"
                  aria-selected={isActive}
                  aria-controls={`tabpanel-${option.value}`}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => setActiveFilter(option.value)}
                  onKeyDown={(event) => {
                    const index = filterOptions.findIndex(item => item.value === option.value);
                    let nextIndex: number;
                    if (event.key === "ArrowRight") nextIndex = (index + 1) % filterOptions.length;
                    else if (event.key === "ArrowLeft") nextIndex = (index + filterOptions.length - 1) % filterOptions.length;
                    else if (event.key === "Home") nextIndex = 0;
                    else if (event.key === "End") nextIndex = filterOptions.length - 1;
                    else return;
                    event.preventDefault();
                    const next = filterOptions[nextIndex];
                    if (!next) return;
                    setActiveFilter(next.value);
                    document.getElementById(`tab-${next.value}`)?.focus();
                  }}
                  className={cn(
                    "min-h-[44px] px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 whitespace-nowrap transition-all duration-200 active:scale-[0.98] border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500",
                    isActive
                      ? "border-emerald-600 bg-emerald-600 text-white shadow-sm shadow-emerald-900/10"
                      : "border-border bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/40 hover:text-emerald-700",
                  )}
                >
                  <Icon size={16} className="shrink-0" />
                  <span>{option.label}</span>
                  {showBadge && (
                    <span
                      role="status"
                      aria-live="polite"
                      className={cn(
                        "ml-1 px-1.5 py-0.5 text-xs rounded-full font-extrabold",
                        isActive
                          ? "bg-emerald-800 text-white"
                          : "bg-emerald-100 text-emerald-800",
                      )}
                    >
                      {unreadCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {errorMessage && (
          <div role="alert" className="text-error mb-4 rounded-xl bg-red-50 p-4 text-sm border border-red-200">
            <p>{errorMessage}</p>
            <button
              type="button"
              className="mt-3 min-h-11 rounded-lg border px-4 font-semibold"
              aria-label="Повторить загрузку уведомлений"
              disabled={isLoading || isPending}
              onClick={() => {
                if (failedAutoReadIds.current) handleMarkAllAsRead(failedAutoReadIds.current);
                else setRetryCount(current => current + 1);
              }}
            >
              Повторить
            </button>
          </div>
        )}

        {/* Панель таба (ARIA tabpanel) */}
        <section
          role="tabpanel"
          id={`tabpanel-${activeFilter}`}
          aria-labelledby={`tab-${activeFilter}`}
          className="space-y-4"
        >
          {isLoading ? (
            <div aria-busy="true" className="min-h-72" />
          ) : notifications.length > 0 ? (
            /* Список уведомлений */
            <ul className="space-y-3" role="list">
              {notifications.map((notification) => (
                <NotificationItem
                  key={notification.id}
                  notification={notification}
                  isMounted={isMounted}
                  pending={pendingNotificationId === notification.id && isPending}
                  onMarkAsRead={handleMarkAsRead}
                />
              ))}
            </ul>
          ) : !errorMessage ? (
            /* Конверсионный Empty State с 2 кнопками */
            <div className="rounded-3xl border border-dashed border-slate-300 bg-white/70 p-8 sm:p-12 text-center flex flex-col items-center justify-center space-y-4 shadow-sm">
              <div className="size-16 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-2">
                <BellOff size={32} />
              </div>

              <div className="space-y-1.5 max-w-md">
                <h2 className="text-xl font-bold text-slate-900">
                  {activeFilter === "unread"
                    ? "Все уведомления прочитаны"
                    : "Уведомлений пока нет"}
                </h2>
                <p className="text-sm text-slate-500 leading-relaxed">
                  {activeFilter === "unread"
                    ? "У вас нет непрочитанных сообщений. Новые оповещения о доставке появятся здесь."
                    : "Здесь будут отображаться этапы доставки ваших заказов, чеки оплаты и персональные скидки."}
                </p>
              </div>

              {/* Две конверсионные CTA кнопки */}
              <div className="flex flex-col sm:flex-row items-center gap-3 pt-3 w-full sm:w-auto">
                <Link
                  href={ROUTES.CATALOG}
                  className="min-h-[44px] w-full sm:w-auto px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-sm shadow-emerald-700/20 hover:shadow transition-all duration-200 active:scale-[0.98] inline-flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
                >
                  <ShoppingBag size={18} />
                  <span>Перейти в каталог</span>
                </Link>

                <Link
                  prefetch={false}
                  href={ROUTES.PROFILE_ORDERS}
                  className="min-h-[44px] w-full sm:w-auto px-6 py-2.5 rounded-xl border border-slate-200 hover:border-emerald-300 bg-white hover:bg-emerald-50/50 text-slate-700 hover:text-emerald-700 font-bold text-sm shadow-sm transition-all duration-200 active:scale-[0.98] inline-flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                >
                  <Package size={18} />
                  <span>Мои заказы</span>
                </Link>
              </div>
            </div>
          ) : null}
          {!isLoading && !errorMessage && total > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
              <p role="status" className="text-sm text-slate-600">Всего {total}</p>
              <Pagination label="Страницы уведомлений" page={page} pages={pages} limit={limit} onPageChange={(next) => changePage(next)} />
            </div>
          )}
        </section>

        {/* Блок доверия и настроек (H3) */}
        <footer className="mt-10 pt-6 border-t border-border/60">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 sm:p-5 rounded-2xl bg-white border border-border flex items-start gap-3.5 shadow-sm">
              <ShieldCheck className="size-6 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Безопасность данных
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Мы отправляем только важную информацию о заказах и доставке, надежно защищая ваши персональные данные.
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5 rounded-2xl bg-white border border-border flex items-start gap-3.5 shadow-sm">
              <RotateCcw className="size-6 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Управление уведомлениями
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  {permission === "loading" ? null : permission === "unsupported" ? "Этот браузер не поддерживает уведомления. На iPhone добавьте сайт на экран «Домой» и откройте его оттуда." : permission === "denied" ? "Уведомления заблокированы. Нажмите значок рядом с адресом сайта, разрешите уведомления и вернитесь сюда." : isSubscribed ? "Включены на этом устройстве. Сообщения о заказе появятся в уведомлениях устройства, даже когда сайт закрыт." : "Отключены на этом устройстве. Включите, чтобы узнавать о заказе и доставке без открытого сайта."}
                </p>
                {permission !== "unsupported" && permission !== "loading" && permission !== "denied" && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" disabled={isPushLoading} onClick={() => void togglePush()} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{isPushLoading ? "Сохраняем…" : isSubscribed ? "Отключить уведомления" : "Включить уведомления"}</button>
                    {isSubscribed && <button type="button" disabled={isPushTesting} onClick={() => void sendTestPush()} className="rounded-xl border border-border px-4 py-2 text-sm font-semibold disabled:opacity-50">{isPushTesting ? "Отправляем…" : "Отправить проверочное"}</button>}
                  </div>
                )}
                {feedback && <p role="status" className="mt-3 text-sm text-slate-700">{feedback}</p>}
              </div>
            </div>
          </div>
        </footer>
      </Container>
    </main>
  );
};

interface NotificationItemProps {
  notification: NotificationResponse;
  isMounted: boolean;
  pending: boolean;
  onMarkAsRead: (notification: NotificationResponse) => void;
}

const NotificationItem = ({
  notification,
  isMounted,
  onMarkAsRead,
  pending,
}: NotificationItemProps) => {
  const Icon = getNotificationIcon(notification.type);

  return (
    <li
      className={cn(
        "group relative rounded-2xl border p-4 sm:p-5 flex items-start gap-4 transition-all duration-200",
        !notification.is_read
          ? "bg-emerald-50/30 border-emerald-500/30 shadow-sm"
          : "bg-white border-border hover:border-slate-300",
      )}
    >
      <span className="size-11 sm:size-12 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
        <Icon size={22} />
      </span>

      <div className="flex-1 min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 max-w-full items-start gap-2">
            <h3 className="min-w-0 text-base font-bold text-slate-900 [overflow-wrap:anywhere]">
              {notification.title}
            </h3>
            {!notification.is_read && (
              <span
                title="Не прочитано"
                className="size-2.5 rounded-full bg-emerald-500 shrink-0"
              />
            )}
          </div>
          <time
            dateTime={notification.created_at}
            suppressHydrationWarning
            className="text-xs text-slate-400 shrink-0"
          >
            {isMounted ? formatDateTime(notification.created_at) : ""}
          </time>
        </div>

        <p className="text-sm text-slate-600 leading-relaxed [overflow-wrap:anywhere]">
          {notification.message}
        </p>

        <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-400">
          <span className="font-medium text-slate-500">
            {getNotificationTypeLabel(notification.type)}
          </span>
          {notification.read_at && isMounted && (
            <span>• Прочитано {formatDateTime(notification.read_at)}</span>
          )}
          {(notification.order_id != null || notification.type.includes("order")) && (
            <Link
              prefetch={false}
              href={notification.order_id != null ? ROUTES.PROFILE_ORDER(notification.order_id) : ROUTES.PROFILE_ORDERS}
              className="inline-flex items-center gap-1 font-bold text-emerald-600 hover:text-emerald-700 min-h-[32px]"
            >
              <span>{notification.order_id != null ? "К заказу" : "К заказам"}</span>
              <ChevronRight size={14} />
            </Link>
          )}
        </div>
      </div>

      {!notification.is_read && (
        <button
          type="button"
          onClick={() => onMarkAsRead(notification)}
          disabled={pending}
          title="Отметить как прочитанное"
          aria-label="Отметить как прочитанное"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 shrink-0 self-center disabled:opacity-50"
        >
          <CheckCircle2 size={20} />
        </button>
      )}
    </li>
  );
};

const toNotificationParams = (filter: NotificationFilter, limit: number): NotificationListParams => {
  if (filter === "unread") {
    return { unread_only: true, page: 1, limit };
  }

  if (filter === "all") {
    return { page: 1, limit };
  }

  return { type: filter, page: 1, limit };
};

const getNotificationIcon = (type: string): typeof Bell => {
  if (type.includes("order")) return PackageCheck;
  if (type.includes("payment")) return CreditCard;
  if (type.includes("delivery")) return Truck;

  return Bell;
};

const getNotificationTypeLabel = (type: string): string => {
  if (type.includes("order")) return "Заказ";
  if (type.includes("payment")) return "Оплата";
  if (type.includes("delivery")) return "Доставка";

  return "Уведомление";
};

const formatDateTime = (value: string): string => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};
