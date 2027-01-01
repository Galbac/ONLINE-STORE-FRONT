"use client";

import { Thumbnail } from "@/shared/ui/thumbnail/Thumbnail";
import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight, ChevronRight, PackageCheck, PackagePlus, Wheat, type LucideIcon,
  BarChart3,
  Calendar,
  ChevronDown,
  Clock,
  Coins,
  CreditCard,
  Images,
  Layers,
  MapPin,
  Package,
  PackageX,
  PieChart,
  ShoppingBasket,
  Sparkles,
  Star,
  Crown,
  Shuffle,
  HeartHandshake,
  Zap,
  Award,
  BellRing,
  Tag,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import type {
  AdminAnalyticsResponse,
  AdminDashboardResponse,
  AdminLowStockResponse,
  AdminSalesResponse,
  AdminSalesSeriesItem,
  CategorySalesItem,
  DeadStockItem,
  PromoCodeAnalyticsItem,
  StatusFunnelItem,
  TopProductItem,
  ZoneSalesItem,
} from "@/entities/admin-dashboard";
import { adminDashboardApi } from "@/entities/admin-dashboard/api/adminDashboardApi";
import { adminOrderApi } from "@/entities/admin-order";
import { ROUTES } from "@/shared/config";
import { toPriceFormat, ORDER_STATUS_LABELS } from "@/shared/lib/format";
import { getStoredAdminAccessToken } from "@/shared/api/adminClient";
import { getAdminErrorMessage } from "@/shared/api";
import { OrderStatusBadge } from "@/shared/ui";
import {
  PRESET_OPTIONS, calculateDatesForPreset, formatDashboardQuantity, formatOrderCount, formatReadableDate,
  formatSalesTimelineDate, getNewOrdersCount, useDashboardFilters,
} from "../lib/useDashboardFilters";
import { DonutChart, type DonutChartItem } from "./DonutChart";

interface AdminDashboardViewProps {
  canCreateProduct: boolean;
  canReadCategories?: boolean;
  canUpload?: boolean;
  queuePreview?: Awaited<ReturnType<typeof adminOrderApi.getQueuePreview>> | null;
  canReadUsers: boolean;
  canPick: boolean;
  canDeliver: boolean;
  canReadOrders?: boolean;
  canReadSales?: boolean;
  dashboard: AdminDashboardResponse;
  lowStock: AdminLowStockResponse | null;
  sales: AdminSalesResponse | null;
  analytics?: AdminAnalyticsResponse | null;
}

type TabType = "overview" | "products" | "customers_operations";

export const AdminDashboardView = ({
  canCreateProduct, canReadUsers, canPick, canDeliver, queuePreview,
  canReadCategories = false,
  canUpload = false,
  canReadOrders = true,
  canReadSales = true,
  dashboard: initialDashboard,
  lowStock: initialLowStock,
  sales: initialSales,
  analytics: initialAnalytics,
}: AdminDashboardViewProps) => {
  const [overview, setOverview] = useState<{
    source: AdminDashboardResponse;
    dashboard: AdminDashboardResponse;
    lowStock: AdminLowStockResponse | null;
  }>();
  const [updatedQueue, setUpdatedQueue] = useState<typeof queuePreview>();
  const queue = updatedQueue ?? queuePreview;
  const queueType = canReadOrders ? null : canPick ? "assembly" : canDeliver ? "courier" : null;
  const [overviewFailed, setOverviewFailed] = useState(false);
  const { dashboard, lowStock } = overview?.source === initialDashboard
    ? overview
    : { dashboard: initialDashboard, lowStock: initialLowStock };
  const [activeTab, setActiveTab] = useState<TabType>("overview");
  const filters = useDashboardFilters("week");

  const [analytics, setAnalytics] = useState<AdminAnalyticsResponse | null>(
    initialAnalytics || null,
  );
  const [salesTimeline, setSalesTimeline] = useState<AdminSalesSeriesItem[]>(
    initialAnalytics?.sales_timeline || initialSales?.series || [],
  );
  const [recentOrders, setRecentOrders] = useState<AdminDashboardResponse["recent_orders"] | null>(dashboard.recent_orders);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadIndex, setReloadIndex] = useState(0);
  const [reports, setReports] = useState(false);
  const reload = () => setReloadIndex(value => value + 1);
  useLiveReload("staff-orders catalog staff-moderation reviews", reload);

  useEffect(() => {
    if (!reloadIndex) return;
    const token = getStoredAdminAccessToken();
    if (!token) return;
    const controller = new AbortController();
    const { signal } = controller;
    const abort = () => controller.abort();
    window.addEventListener("pagehide", abort);
    void Promise.all([
      adminDashboardApi.getSummary(token, signal),
      initialLowStock ? adminDashboardApi.getLowStock({ limit: 6, offset: 0 }, token, signal) : null,
      queueType ? adminOrderApi.getQueuePreview(queueType, token, signal) : null,
    ]).then(([dashboard, lowStock, preview]) => {
      if (signal.aborted || token !== getStoredAdminAccessToken()) return;
      setOverview({ source: initialDashboard, dashboard, lowStock });
      setUpdatedQueue(preview);
      setOverviewFailed(false);
    }).catch(() => {
      if (!signal.aborted && token === getStoredAdminAccessToken()) setOverviewFailed(true);
    });
    return () => {
      abort();
      window.removeEventListener("pagehide", abort);
    };
  }, [initialDashboard, initialLowStock, reloadIndex, queueType]);

  const overviewWarning = overviewFailed && (
    <div role="status" className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
      Не удалось обновить сводку. Показаны предыдущие данные.{" "}
      <button type="button" className="font-semibold underline" onClick={reload}>Повторить</button>
    </div>
  );

  // Custom date range picker popover state
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [showCalculation, setShowCalculation] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);
  const dateButton = useRef<HTMLButtonElement>(null);
  const [customStartDate, setCustomStartDate] = useState(filters.dateFrom);
  const [customEndDate, setCustomEndDate] = useState(filters.dateTo);


  // Fetch data on filter change
  useEffect(() => {
    if (!canReadSales) return;
    let isCancelled = false;
    const controller = new AbortController();
    const abort = () => { isCancelled = true; controller.abort(); };
    const resume = (event: PageTransitionEvent) => { if (event.persisted) setReloadIndex(value => value + 1); };
    window.addEventListener("pagehide", abort);
    window.addEventListener("beforeunload", abort);
    window.addEventListener("pageshow", resume);

    const fetchFilteredData = async () => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const token = getStoredAdminAccessToken();

        // 1. Fetch full analytics for period
        const res = await adminDashboardApi.getAnalytics(filters.filterParams, token, controller.signal);
        if (isCancelled) return;
        setAnalytics(res);
        setSalesTimeline(res.sales_timeline ?? []);
        if (!canReadOrders) return;

        // 2. Fetch orders within period to sync KPI and Recent Orders list
        try {
          const ordersRes = await adminOrderApi.getList(
            {
              date_from: res.date_from,
              date_to: res.date_to,
              limit: "10",
            },
            token,
            controller.signal,
          );
          if (isCancelled) return;
          setRecentOrders(ordersRes.items);
        } catch (error: unknown) {
          if (!isCancelled) {
            setRecentOrders(null);
            setLoadError(getAdminErrorMessage(error, "Не удалось загрузить заказы за выбранный период."));
          }
        }
      } catch (error: unknown) {
        if (!isCancelled) {
          setAnalytics(null);
          setLoadError(getAdminErrorMessage(error, "Не удалось обновить аналитику."));
        }
      } finally {
        if (!isCancelled) setIsLoading(false);
      }
    };

    fetchFilteredData();

    return () => {
      abort();
      window.removeEventListener("pagehide", abort);
      window.removeEventListener("beforeunload", abort);
      window.removeEventListener("pageshow", resume);
    };
  }, [filters.preset, filters.dateFrom, filters.dateTo, filters.filterParams, initialAnalytics, reloadIndex, canReadOrders, canReadSales]);

  const handleStartDateChange = (value: string) => {
    setDateError(null);
    setCustomStartDate(value);
  };
  const handleEndDateChange = (value: string) => {
    setDateError(null);
    setCustomEndDate(value);
  };
  const closeDatePicker = () => {
    setIsDatePickerOpen(false);
    dateButton.current?.focus();
  };
  const handleApplyCustomRange = (event: React.FormEvent) => {
    event.preventDefault();
    if (!customStartDate || !customEndDate) {
      setDateError("Укажите обе даты.");
      return;
    }
    if (customStartDate > customEndDate) {
      setDateError("Дата начала не может быть позже даты окончания.");
      return;
    }
    setDateError(null);
    filters.setCustomRange(customStartDate, customEndDate);
    closeDatePicker();
  };

  const fin = analytics?.financial;
  const revenue = fin ? fin.total_revenue : initialSales?.total_amount;
  const aov = fin ? fin.average_order_value : initialSales?.average_order_value;
  const ordersCount = fin ? fin.orders_count : initialSales?.orders_count;
  const timeline = salesTimeline;

  // Convert Payment breakdown to Donut items
  const paymentDonutItems: DonutChartItem[] = (analytics?.payment_breakdown || []).map((item) => ({
    id: item.method,
    label: item.label,
    value: Number(item.amount),
    share_percent: item.share_percent,
  }));

  // Convert Delivery breakdown to Donut items
  const deliveryDonutItems: DonutChartItem[] = (analytics?.delivery_breakdown || []).map(
    (item) => ({
      id: item.type,
      label: item.label,
      value: item.count,
      share_percent: item.share_percent,
    }),
  );

  const day = dashboard.orders.business_date ?? calculateDatesForPreset("today").dateTo;
  const todayOrders = `${ROUTES.ADMIN_ORDERS}?date_from=${day}&date_to=${day}`;
  const activeProducts = `${ROUTES.ADMIN_PRODUCTS}?is_active=true`;
  const replenish = `${ROUTES.ADMIN_PRODUCTS}?low_stock=true&is_active=true`;
  const hasSales = canReadSales && dashboard.sales;
  const dailyMetrics = [
    ...(canReadOrders ? [
      { label: "Новые заказы", count: dashboard.orders.new_count, href: `${ROUTES.ADMIN_ORDERS}?status=new` },
      { label: "Заказы сегодня", count: dashboard.orders.today_count, href: todayOrders },
    ] : []),
    ...(lowStock ? [
      { label: "К пополнению", count: lowStock.total, href: replenish },
      { label: "Активных товаров", count: dashboard.products.total_active, href: activeProducts },
    ] : []),
  ];

  const shift = (
    <section className="daily-shift">
      <div className="shift-ticket">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-extrabold tracking-tight">Моя смена</h1>
          <span className="flex max-w-[55%] items-center gap-1 text-right text-sm font-bold [overflow-wrap:anywhere]">
            {dashboard.orders.store_id ? (dashboard.orders.store_address ? `№${dashboard.orders.store_id} · ${dashboard.orders.store_address}` : `Магазин №${dashboard.orders.store_id}`) : <><Wheat size={19} /> Победа</>}
          </span>
        </div>
        {hasSales && (
          <div className="mt-4">
            <p className="text-sm font-medium">Продажи сегодня · {formatReadableDate(day)}</p>
            <strong className="shift-amount">{toPriceFormat(hasSales.today_amount)}</strong>
            <p className="mt-1 text-sm">Оплачено {dashboard.orders.paid_today_count} из {dashboard.orders.today_count} · до возвратов</p>
          </div>
        )}
        {queueType && (
          <div className="mt-4">
            <span className="text-sm font-semibold">{canPick ? "В очереди на сборку" : "К доставке и в пути"}</span>
            <strong className="shift-amount">{queue?.total ?? (canPick ? dashboard.orders.assembly_count : dashboard.orders.courier_count) ?? "—"}</strong>
          </div>
        )}
        <div className="shift-shortcuts">
          {canReadSales && <button type="button" onClick={() => { setReports(true); window.scrollTo(0, 0); }}>
            <BarChart3 />Аналитика и отчёты
          </button>}
          {canPick && <Link href={ROUTES.ADMIN_ORDERS_ASSEMBLY} prefetch={false}><PackageCheck />{queueType ? "Открыть очередь сборки" : "Собрать заказ"}
            {!queueType && dashboard.orders.assembly_count != null && <b>{dashboard.orders.assembly_count}</b>}</Link>}
          {canDeliver && <Link href={ROUTES.ADMIN_ORDERS_COURIER} prefetch={false}><Truck />Маршрутный лист
            {!queueType && dashboard.orders.courier_count != null && <b>{dashboard.orders.courier_count}</b>}</Link>}
          {canCreateProduct && lowStock && <Link href={ROUTES.ADMIN_PRODUCT_CREATE} prefetch={false}><PackagePlus />Новый товар</Link>}
        </div>
      </div>
      {dailyMetrics.length > 0 && (
        <div className="shift-metrics">
          {dailyMetrics.map(metric => (
            <Link key={metric.href} href={metric.href} prefetch={false}>
              <span>{metric.label}</span>
              {dashboard.orders.store_id && (metric.href === activeProducts || metric.href === replenish) ? (
                <span className="mt-1 text-xs font-medium">По всей сети</span>
              ) : null}
              <b>{metric.count.toLocaleString("ru-RU")}</b>
              <ArrowUpRight aria-hidden size={18} />
            </Link>
          ))}
        </div>
      )}
      {canReadOrders && dashboard.recent_orders.length > 0 && (
        <section className="mt-4 lg:hidden">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg font-bold">Последние заказы</h2>
            <Link className="p-2 font-semibold text-accent-primary" href={ROUTES.ADMIN_ORDERS}>Все</Link>
          </div>
          <div className="shift-links">
            {dashboard.recent_orders.map(order => (
              <Link key={order.id} href={ROUTES.ADMIN_ORDER(order.id)} prefetch={false}>
                <span className="flex flex-col items-start gap-1">
                  {order.order_number}
                  <OrderStatusBadge status={order.status} />
                </span>
                <b>{toPriceFormat(order.final_price)}</b><ChevronRight />
              </Link>
            ))}
          </div>
        </section>
      )}
    </section>
  );

  if (!canReadSales) {
    const queuePath = canPick ? ROUTES.ADMIN_ORDERS_ASSEMBLY : ROUTES.ADMIN_ORDERS_COURIER;
    return (
      <>
        {overviewWarning}
        {shift}
        {!queueType && lowStock && (
          <div className="mt-5 grid items-start gap-4 lg:grid-cols-2">
            <section className="min-w-0 rounded-3xl border border-border bg-bg-primary p-4 sm:p-5">
              <h2 className="mb-2 text-lg font-bold">Работа с каталогом</h2>
              {[
                { href: ROUTES.ADMIN_PRODUCTS, label: "Товары", detail: "Поиск по названию или артикулу", icon: Package },
                ...(canReadCategories ? [{ href: ROUTES.ADMIN_CATEGORIES, label: "Категории", detail: "Названия, обложки и порядок на витрине", icon: Layers }] : []),
                ...(canUpload ? [{ href: ROUTES.ADMIN_UPLOADS, label: "Медиатека", detail: "Фотографии и файлы", icon: Images }] : []),
              ].map(({ href, label, detail, icon: Icon }) => (
                <Link href={href} key={href} prefetch={false} className="flex items-center gap-3 border-b border-border py-3 last:border-none hover:text-accent-primary">
                  <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent-light text-accent-primary">
                    <Icon size={21} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block">{label}</strong>
                    <span className="text-sm text-text-secondary">{detail}</span>
                  </span>
                  <ChevronRight size={17} aria-hidden className="shrink-0 text-text-secondary" />
                </Link>
              ))}
            </section>
            <LowStockWidget lowStock={lowStock} />
          </div>
        )}
        {queueType && (
          <section className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-lg font-bold">Ближайшие задачи</h2>
              <Link href={queuePath} className="inline-flex min-h-11 items-center font-semibold text-accent-primary">Все <ChevronRight size={18} /></Link>
            </div>
            {!queue ? <button type="button" className="min-h-11 font-semibold text-accent-primary" onClick={reload}>Загрузить заказы</button>
              : !queue.items.length ? <p className="rounded-2xl bg-white p-5 text-text-secondary">Сейчас очередь пуста. Новые заказы появятся здесь.</p>
              : <div className="divide-y divide-border rounded-2xl bg-white px-4">
                {queue.items.map(order => (
                  <Link className="flex items-center gap-3 py-4 hover:text-accent-primary" prefetch={false}
                    key={order.id} href={`${queuePath}?order=${order.id}`}>
                    <span className="min-w-0 flex-1">
                      <strong className="block [overflow-wrap:anywhere]">{order.order_number}</strong>
                      {order.destination && <span className="mt-1 block text-sm font-semibold [overflow-wrap:anywhere]">{order.destination}</span>}
                      <span className="text-sm text-text-secondary">
                        {[order.delivery_type === "pickup" ? "Самовывоз" : "Доставка", order.delivery_date && formatReadableDate(order.delivery_date),
                          order.delivery_time_slot_label].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <OrderStatusBadge status={order.status} /><ChevronRight className="shrink-0" size={17} />
                  </Link>
                ))}
              </div>}
          </section>
        )}
      </>
    );
  }

  return (
    <>
    {overviewWarning}
    <div className={reports ? "hidden lg:block" : undefined}>{shift}</div>
    <div className={reports ? "space-y-6" : "hidden space-y-6 lg:block"}>
      <button type="button" className="flex h-11 items-center gap-1 font-bold text-accent-primary lg:hidden"
        onClick={() => { setReports(false); window.scrollTo(0, 0); }}>
        <ChevronRight className="rotate-180" /> Моя смена
      </button>
      {/* Header & Unified Date Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 lg:mt-7">
        <h2 className="text-2xl font-extrabold tracking-tight">Аналитика</h2>

        {/* Unified Filter Preset Buttons + Custom Date Picker */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Presets */}
          <div className="grid w-full grid-cols-5 items-stretch rounded-2xl border border-slate-200/80 bg-slate-100 p-1 sm:inline-flex sm:w-auto sm:flex-wrap sm:gap-1">
            {PRESET_OPTIONS.map((p) => {
              const isActive = filters.preset === p.value;
              return (
                <button
                  key={p.value}
                  type="button"
                  aria-pressed={isActive}
                  disabled={isLoading}
                  onClick={() => {
                    setIsDatePickerOpen(false);
                    filters.setPreset(p.value);
                  }}
                  className={`min-h-11 cursor-pointer rounded-xl text-[11px] font-bold transition-colors min-[380px]:text-xs sm:px-3 ${
                    isActive
                      ? "bg-white font-extrabold text-emerald-800 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {/* Custom Date Range Popover Button */}
          <div className="relative w-full sm:w-auto" onKeyDown={(event) => {
            if (isDatePickerOpen && event.key === "Escape") {
              event.preventDefault();
              closeDatePicker();
            }
          }}>
            <button
              ref={dateButton}
              type="button"
              aria-expanded={isDatePickerOpen}
              aria-controls={isDatePickerOpen ? "dashboard-date-range" : undefined}
              onClick={() => {
                setDateError(null);
                setCustomStartDate(analytics?.date_from ?? filters.dateFrom);
                setCustomEndDate(analytics?.date_to ?? filters.dateTo);
                setIsDatePickerOpen(!isDatePickerOpen);
              }}
              className={`inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-2xl border px-3 py-2 text-xs font-bold transition-colors ${
                filters.isCustom
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800 shadow-xs"
                  : "border-slate-200/80 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Calendar
                size={14}
                className={filters.isCustom ? "text-emerald-600" : "text-slate-400"}
              />
              <span>{filters.isCustom ? filters.label : "Выбрать даты"}</span>
              <ChevronDown
                size={14}
                className={`text-slate-400 transition-transform ${isDatePickerOpen ? "rotate-180" : ""}`}
              />
            </button>

            {isDatePickerOpen && (
              <form
                id="dashboard-date-range"
                onSubmit={handleApplyCustomRange}
                className="relative z-30 mt-2 w-full space-y-3 rounded-2xl sm:absolute sm:top-full sm:right-0 sm:w-72 border border-slate-200 bg-white p-4 shadow-xl"
              >
                <div className="text-xs font-bold text-slate-800">Произвольный диапазон</div>
                <div className="space-y-2 text-xs">
                  <div>
                    <label htmlFor="dashboard-date-from" className="mb-1 block text-slate-600">Дата начала</label>
                    <input
                      id="dashboard-date-from"
                      aria-invalid={!!dateError}
                      aria-describedby={dateError ? "dashboard-date-error" : undefined}
                      type="date"
                      value={customStartDate}
                      onChange={(e) => handleStartDateChange(e.target.value)}
                      className="h-11 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-base outline-none focus:border-emerald-600 sm:text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="dashboard-date-to" className="mb-1 block text-slate-600">Дата окончания</label>
                    <input
                      id="dashboard-date-to"
                      aria-invalid={!!dateError}
                      aria-describedby={dateError ? "dashboard-date-error" : undefined}
                      type="date"
                      value={customEndDate}
                      onChange={(e) => handleEndDateChange(e.target.value)}
                      className="h-11 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-base outline-none focus:border-emerald-600 sm:text-sm"
                    />
                  </div>
                </div>
                {dateError && <p id="dashboard-date-error" role="alert" className="text-xs font-medium text-rose-700">{dateError}</p>}
                <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-1">
                  <button type="submit" disabled={!customStartDate || !customEndDate || customStartDate > customEndDate} className="min-h-11 rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white">Применить</button>
                  <button
                    type="button"
                    onClick={closeDatePicker}
                    className="min-h-11 px-3 text-xs text-slate-600 hover:text-slate-800"
                  >
                    Закрыть
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>

      {loadError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
        <p>{loadError}</p>
        <button type="button" disabled={isLoading} onClick={() => setReloadIndex((value) => value + 1)} className="min-h-11 rounded-lg border border-rose-200 px-3 font-semibold disabled:opacity-50">Повторить загрузку</button>
      </div> : null}
      <div className="!mt-2 lg:!-mb-1">
        <button
          type="button"
          aria-controls="dashboard-calculation"
          aria-expanded={showCalculation}
          onClick={() => setShowCalculation((open) => !open)}
          className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 text-sm font-semibold text-accent-primary lg:min-h-7 lg:w-auto"
        >
          Как считаются показатели
          <ChevronDown aria-hidden size={18} className={showCalculation ? "rotate-180" : undefined} />
        </button>
        <p id="dashboard-calculation" hidden={!showCalculation} className="mt-1 max-w-prose text-sm leading-relaxed text-text-secondary">
          Период определяется датой создания заказа. Выручка учитывает все успешные возвраты по этим заказам.
          Средний чек и способы оплаты показаны до возвратов.
          Продажи товаров и продажи по зонам учитывают оплаченные заказы до возвратов, кроме отменённых.
          Суммы позиций не учитывают скидки на весь заказ, списанные бонусы и доставку.
        </p>
      </div>
      {!analytics && !isLoading ? <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Аналитика за выбранный период недоступна.</p> : null}

      {/* Clean Navigation Tabs without raw numbering */}
      <div className="grid grid-cols-[0.8fr_1.1fr_1.1fr] border-b border-slate-200 sm:flex sm:gap-2">
        {[
          { id: "overview", label: "Обзор", icon: TrendingUp },
          { id: "products", label: "Продажи и товары", icon: Package },
          { id: "customers_operations", label: "Клиенты и операции", icon: Users },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => setActiveTab(tab.id as TabType)}
              className={`flex min-w-0 cursor-pointer flex-col items-center justify-center gap-1.5 border-b-2 px-1 py-2.5 text-center text-xs font-bold text-balance transition-colors sm:flex-row sm:gap-2 sm:px-3 sm:text-sm ${
                isActive
                  ? "rounded-t-xl border-emerald-600 bg-emerald-50/50 text-emerald-800"
                  : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
              }`}
            >
              <Icon size={16} className={isActive ? "text-emerald-600" : "text-slate-400"} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. OVERVIEW TAB */}
      {analytics && activeTab === "overview" && (
        <div className="space-y-6">
          {/* KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              icon={Wallet}
              href={canReadOrders ? `/admin/orders?date_from=${analytics.date_from}&date_to=${analytics.date_to}` : undefined} label="Выручка"
              value={toPriceFormat(fin?.net_revenue ?? revenue)}
              subLabel={`Оплаты до возвратов: ${toPriceFormat(fin?.total_revenue ?? revenue)} • Возвраты: ${toPriceFormat(fin?.refunds_amount ?? 0)}`}
            />
            <KpiCard
              icon={ShoppingBasket}
              href={canReadOrders ? `/admin/orders?date_from=${analytics.date_from}&date_to=${analytics.date_to}` : undefined} label="Средний чек до возвратов"
              value={toPriceFormat(aov)}
              subLabel={`Оплаченных заказов: ${fin?.paid_orders_count ?? 0} • Курьер: ${toPriceFormat(fin?.aov_delivery ?? aov)} • ПВЗ: ${toPriceFormat(fin?.aov_pickup ?? aov)}`}
            />
            <KpiCard
              icon={Users}
              href={canReadUsers ? ROUTES.ADMIN_USERS : undefined} label="Клиентская база сейчас"
              value={(analytics?.customers.total_customers ?? dashboard.users.total).toLocaleString(
                "ru-RU",
              )}
              subLabel={`Регистраций за период: ${analytics?.customers.new_customers ?? 0} • Повторных: ${analytics?.customers.repeat_customers ?? 0}`}
            />
            <KpiCard
              icon={PackageX}
              href={lowStock && !dashboard.orders.store_id ? ROUTES.ADMIN_PRODUCTS + "?in_stock=false" : undefined} label="Нет в наличии сейчас"
              value={(analytics?.inventory.out_of_stock_count ?? 0).toLocaleString("ru-RU")}
              subLabel={analytics.inventory.estimated_lost_revenue != null
                ? `Упущенная выручка: ${toPriceFormat(analytics.inventory.estimated_lost_revenue)}`
                : `Всего товаров с учётом скрытых: ${analytics.inventory.total_products.toLocaleString("ru-RU")}`}
            />
          </div>

          {/* Timeline and Funnel */}
          <p className="text-xs text-slate-500">Создано заказов: {ordersCount}. Их общая стоимость: {toPriceFormat(fin?.gmv ?? 0)}, включая неоплаченные и отменённые.</p>
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(340px,0.8fr)]">
            <SalesTimelineChart timeline={timeline} periodLabel={filters.label} groupBy={analytics?.sales_timeline_group_by ?? "day"} />
            <StatusFunnelWidget funnel={analytics?.status_funnel || []} />
          </div>

          {/* Donut Charts with Fallback Empty States */}
          <div className="grid gap-6 sm:grid-cols-2">
            <DonutChart
              title="Оплаты до возвратов"
              icon={CreditCard}
              items={paymentDonutItems}
              emptyTitle="Нет данных об оплатах"
              emptyDescription={`За выбранный период (${filters.label}) оплаченных заказов не найдено.`}
              valueFormatter={toPriceFormat}
              badge={
                fin?.acquiring_saved_amount && Number(fin.acquiring_saved_amount) > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                    <Zap size={12} className="fill-emerald-600 text-emerald-600" />
                    Экономия СБП: ~{toPriceFormat(fin.acquiring_saved_amount)}
                  </span>
                ) : null
              }
            />
            <DonutChart
              title="Каналы доставки"
              icon={Truck}
              items={deliveryDonutItems}
              emptyTitle="Нет данных о доставках"
              emptyDescription={`За выбранный период (${filters.label}) доставок не зафиксировано.`}
              valueFormatter={(v) => `${v} зак.`}
            />
          </div>

          {/* Synchronized Orders and Low Stock */}
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(340px,0.9fr)]">
            {canReadOrders ? <RecentOrdersWidget
              orders={recentOrders}
              loading={isLoading}
              newOrdersCount={getNewOrdersCount(analytics.status_funnel)}
              periodLabel={filters.label}
            /> : null}
            {lowStock ? <LowStockWidget lowStock={lowStock} /> : null}
          </div>
        </div>
      )}


      {/* 2. PRODUCTS & ABC ANALYSIS TAB */}
      {analytics && activeTab === "products" && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(340px,0.7fr)]">
            <TopProductsTable items={analytics?.top_products || []} />
            <CategorySalesWidget categories={analytics?.category_sales || []} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {analytics?.market_basket && analytics.market_basket.length > 0 ? (
              <MarketBasketWidget items={analytics.market_basket} />
            ) : null}
            {analytics?.dead_stock && analytics.dead_stock.length > 0 ? (
              <DeadStockWidget items={analytics.dead_stock} />
            ) : null}
          </div>

          {analytics?.inventory?.top_stock_alerts &&
          analytics.inventory.top_stock_alerts.length > 0 ? (
            <TopStockAlertsWidget items={analytics.inventory.top_stock_alerts} />
          ) : null}
        </div>
      )}

      {/* 3. CUSTOMER & OPERATIONS TAB */}
      {analytics && activeTab === "customers_operations" && (
        <div className="space-y-6">
          {/* Operations & Delivery KPIs */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Время выполнения заказа</p>
              <p className="mt-2 text-xl font-black text-emerald-600">
                {analytics?.operations?.total_lifecycle_minutes != null ? `${analytics.operations.total_lifecycle_minutes} мин` : "Нет данных"}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Сборка: {analytics?.operations?.picking_minutes != null ? `${analytics.operations.picking_minutes}м` : "—"} • В пути:{" "}
                {analytics?.operations?.transit_minutes != null ? `${analytics.operations.transit_minutes}м` : "—"}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Оценка товаров</p>
              <p className="mt-2 flex items-center gap-1.5 text-xl font-black text-amber-500">
                <Star size={18} className="fill-amber-400 text-amber-400" />
                {analytics?.operations?.csat_score != null ? `${analytics.operations.csat_score} / 5.0` : "Нет данных"}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Отзывов за период — {analytics.operations?.total_reviews_count ?? "нет данных"}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Повторные покупатели</p>
              <p className="mt-2 text-xl font-black text-emerald-600">
                {analytics.customers.period_buyers > 0
                  ? `${analytics.customers.repeat_purchase_rate.toLocaleString("ru-RU")}%` : "Нет данных"}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {analytics.customers.period_buyers > 0
                  ? `${analytics.customers.repeat_customers} из ${analytics.customers.period_buyers} покупателей периода с учётом прошлых покупок`
                  : "Учитываются оплаченные покупки без отмен и полных возвратов"}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Доля отмен</p>
              <p className="mt-2 text-xl font-black text-blue-600">
                {analytics.operations?.cancel_rate_percent != null && analytics.financial.orders_count
                  ? `${analytics.operations.cancel_rate_percent.toLocaleString("ru-RU")}%` : "Нет данных"}
              </p>
              <p className="mt-1 text-xs text-slate-500">Среди всех заказов за период</p>
            </div>
            {analytics.operations?.nps_score != null && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <p className="text-xs font-medium text-slate-500">Индекс лояльности клиентов (NPS)</p>
                <p className="mt-2 text-xl font-black text-emerald-600">{analytics.operations.nps_score.toLocaleString("ru-RU")}</p>
              </div>
            )}
            {analytics.operations?.on_time_delivery_percent != null && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <p className="text-xs font-medium text-slate-500">Доставлено вовремя</p>
                <p className="mt-2 text-xl font-black text-blue-600">{analytics.operations.on_time_delivery_percent.toLocaleString("ru-RU")}%</p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <ZoneSalesWidget items={analytics?.zone_sales || []} />
            <HourlyHeatmapWidget items={analytics?.hourly_distribution || []} />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <PromoCodesAnalyticsWidget items={analytics?.promo_codes || []} />
            <LoyaltyAnalyticsWidget loyalty={analytics?.loyalty} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <RfmSegmentationWidget rfm={analytics?.rfm_segments} />
            <SubstitutionSplitWidget items={analytics?.substitution_split || []} />
          </div>

          <RetentionCohortWidget cohorts={analytics?.retention_cohorts || []} />

          {analytics?.operations?.top_couriers && analytics.operations.top_couriers.length > 0 ? (
            <CouriersRatingWidget
              couriers={analytics.operations.top_couriers}
              totalTips={analytics.operations.total_tips_amount}
            />
          ) : null}
        </div>
      )}
    </div>
    </>
  );
};

/* Sub-components */

function KpiCard({
  icon: Icon, href, label, value, subLabel,
}: {
  icon: LucideIcon;
  href: string | undefined;
  label: string;
  value: string;
  subLabel: string;
}) {
  const content = (
    <>
      <div className="flex items-center gap-2 text-sm font-semibold text-text-secondary">
        <Icon size={18} aria-hidden className="shrink-0 text-accent-primary" />
        <p>{label}</p>
      </div>
      <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums [overflow-wrap:anywhere]">{value}</p>
      <p className="mt-2 text-xs leading-relaxed text-text-muted">{subLabel}</p>
    </>
  );
  const card = "block min-w-0 rounded-2xl border border-border bg-white p-4";
  return href ? (
    <Link href={href} prefetch={false} className={`${card} transition-colors hover:border-accent-primary`}>
      {content}
    </Link>
  ) : <div className={card}>{content}</div>;
}

function SalesTimelineChart({
  timeline,
  periodLabel,
  groupBy = "day",
}: {
  timeline: AdminSalesSeriesItem[];
  periodLabel: string;
  groupBy?: "day" | "month";
}) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const selected = timeline.find((item) => item.date === selectedDate) ?? timeline.at(-1);
  const chartRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const chart = chartRef.current;
    const bar = chart?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
    if (!chart || !bar) return;
    const revealBar = () => {
      const area = chart.getBoundingClientRect();
      const bounds = bar.getBoundingClientRect();
      if (bounds.right > area.right) chart.scrollLeft += bounds.right - area.right;
      else if (bounds.left < area.left) chart.scrollLeft -= area.left - bounds.left;
    };
    revealBar();
    const observer = new ResizeObserver(revealBar);
    observer.observe(chart);
    return () => observer.disconnect();
  }, [selected?.date, timeline.length]);
  const describe = (item: AdminSalesSeriesItem) => [
    groupBy === "month" ? formatSalesTimelineDate(item.date, groupBy) : formatReadableDate(item.date),
    toPriceFormat(item.amount),
    formatOrderCount(item.orders_count),
  ].join(" · ");
  const maxAmount = Math.max(...timeline.map((i) => Number(i.amount)), 0);
  const minAmount = Math.min(...timeline.map((i) => Number(i.amount)), 0);
  const amountRange = maxAmount - minAmount;
  const zeroPct = amountRange > 0 ? -minAmount / amountRange * 100 : 0;

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="flex items-center gap-2 text-base font-black text-slate-900 sm:text-lg">
            <TrendingUp size={18} className="text-emerald-600" />
            Динамика выручки
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">Период: {periodLabel}</p>
        </div>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
          Всего {formatOrderCount(timeline.reduce((s, i) => s + i.orders_count, 0))}
        </span>
      </div>

      {selected && (
        <p aria-live="polite" className="mt-3 text-sm font-semibold text-slate-700">
          {describe(selected)}
        </p>
      )}
      <div
        role="group"
        ref={chartRef}
        aria-label="Выручка по периодам"
        className={`mt-4 flex items-end gap-1.5 overflow-x-auto pb-2 sm:gap-2 ${timeline.length === 1 ? "h-36" : "h-60"}`}
      >
        {timeline.length > 0 ? (
          timeline.map((item) => {
            const amt = Number(item.amount);
            const heightPct = amountRange > 0 ? Math.abs(amt) / amountRange * 100 : 0;
            const bottomPct = amt < 0 ? zeroPct - heightPct : zeroPct;
            const shortDate = formatSalesTimelineDate(item.date, groupBy);

            return (
              <button
                key={String(item.date)}
                type="button"
                aria-label={describe(item)}
                aria-pressed={selected === item}
                tabIndex={selected === item ? 0 : -1}
                onClick={() => setSelectedDate(item.date)}
                onFocus={() => setSelectedDate(item.date)}
                onKeyDown={(event) => {
                  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                  const bar = event.currentTarget;
                  const next = event.key === "ArrowRight" ? bar.nextElementSibling :
                    event.key === "ArrowLeft" ? bar.previousElementSibling :
                    event.key === "Home" ? bar.parentElement?.firstElementChild :
                    event.key === "End" ? bar.parentElement?.lastElementChild : null;
                  if (!(next instanceof HTMLButtonElement)) return;
                  event.preventDefault();
                  next.focus();
                }}
                className="group flex h-full flex-1 cursor-pointer flex-col items-center justify-end gap-1.5 rounded-lg px-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-700 aria-pressed:bg-emerald-50"
              >
                <span className="relative flex w-full min-w-9 flex-1 items-end justify-center">
                  {minAmount < 0 ? <span className="absolute h-px w-full bg-slate-300" style={{ bottom: `${zeroPct}%` }} /> : null}
                  <span
                    className={`absolute w-full max-w-16 cursor-pointer rounded-t-lg shadow-xs transition-all ${amt < 0 ? "bg-rose-500 group-hover:bg-rose-600" : "bg-emerald-500 group-hover:bg-emerald-600"}`}
                    style={{ height: `${heightPct}%`, bottom: `${bottomPct}%` }}
                    title={describe(item)}
                  />
                </span>
                <span className="text-[11px] font-medium whitespace-nowrap text-slate-600 group-hover:text-slate-900">
                  {shortDate}
                </span>
              </button>
            );
          })
        ) : (
          <div className="flex size-full items-center justify-center text-xs text-slate-400">
            Нет данных за выбранный период
          </div>
        )}
      </div>
    </section>
  );
}

function StatusFunnelWidget({ funnel }: { funnel: StatusFunnelItem[] }) {
  const totalInFunnel = funnel.reduce((acc, curr) => acc + curr.count, 0);

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs sm:p-6">
      <h2 className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3 text-base font-black text-slate-900">
        <Layers size={18} className="text-emerald-600" />
        <span>Воронка заказов</span>
      </h2>
      <div className="space-y-3">
        {funnel.length > 0 && totalInFunnel > 0 ? (
          funnel.map((item) => (
            <div key={item.status} className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs font-bold">
                <span className="text-slate-700">
                  {ORDER_STATUS_LABELS[item.status.toLowerCase()] || item.label}
                </span>
                <span className="font-mono text-slate-900">
                  {item.count} зак. ({item.share_percent}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full ${
                    item.status === "delivered"
                      ? "bg-emerald-500"
                      : item.status === "cancelled"
                        ? "bg-rose-500"
                        : "bg-blue-500"
                  }`}
                  style={{ width: `${Math.min(item.share_percent, 100)}%` }}
                />
              </div>
            </div>
          ))
        ) : (
          <div className="flex flex-col items-center justify-center space-y-2 py-8 text-center">
            <div className="flex size-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <Layers size={20} />
            </div>
            <p className="text-xs font-bold text-slate-700">Нет данных по статусам</p>
            <p className="max-w-xs text-[11px] text-slate-400">
              За выбранный период заказы не проходили этапы воронки.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

function CategorySalesWidget({ categories }: { categories: CategorySalesItem[] }) {
  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
      <h2 className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3 text-base font-black text-slate-900">
        <PieChart size={18} className="text-emerald-600" />
        Сумма позиций по категориям
      </h2>
      <div className="space-y-3">
        {categories.length > 0 ? (
          categories.map((c) => (
            <div key={c.category_id ?? "uncategorized"} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-800">{c.category_name}</span>
                <span className="font-black text-slate-900">{toPriceFormat(c.total_amount)}</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-teal-500"
                    style={{ width: `${Math.min(c.share_percent, 100)}%` }}
                  />
                </div>
                <span className="w-10 text-right text-[11px] font-bold text-slate-500">
                  {c.share_percent}%
                </span>
              </div>
            </div>
          ))
        ) : (
          <p className="text-xs text-slate-400">Нет продаж по категориям за период</p>
        )}
      </div>
    </section>
  );
}

function TopProductsTable({ items }: { items: TopProductItem[] }) {
  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <h2 className="flex items-center gap-2 text-base font-black text-slate-900">
          <Sparkles size={18} className="text-amber-500" />
          Лидеры продаж
        </h2>
        <span className="text-xs font-medium text-slate-500">По сумме позиций</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-100 text-[11px] font-bold text-slate-400 uppercase">
              <th className="pb-2 font-medium">ABC</th>
              <th className="pb-2 font-medium">Товар</th>
              <th className="pb-2 text-right font-medium">Продано</th>
              <th className="pb-2 text-right font-medium">Сумма позиций</th>
              <th className="pb-2 text-right font-medium">Остаток</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((p) => {
              const group = p.abc_group || "—";
              const badgeBg =
                group === "A"
                  ? "bg-emerald-100 text-emerald-800"
                  : group === "B"
                    ? "bg-amber-100 text-amber-800"
                    : "bg-slate-100 text-slate-600";
              return (
                <tr key={`${p.id}-${p.unit}`} className="transition hover:bg-slate-50">
                  <td className="py-2.5 pr-2 whitespace-nowrap">
                    <span
                      className={`inline-block rounded-lg px-1.5 py-0.5 text-center text-xs font-black ${badgeBg}`}
                    >
                      {group}
                    </span>
                  </td>
                  <td className="py-2.5 pr-2 font-bold text-slate-900">
                    <p className="[overflow-wrap:anywhere]">{p.name}</p>
                    {p.category_name ? (
                      <span className="text-[10px] font-normal text-slate-400">
                        {p.category_name}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2.5 text-right font-semibold text-slate-700">
                    {formatDashboardQuantity(p.sold_quantity)} {p.unit}
                  </td>
                  <td className="py-2.5 text-right font-black text-emerald-700">
                    {toPriceFormat(p.total_sales)}
                  </td>
                  <td className="py-2.5 text-right font-bold text-slate-600">{formatDashboardQuantity(p.current_stock)} {p.stock_unit || p.unit}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {items.length === 0 && (
          <p className="pt-4 text-sm text-slate-500">За выбранный период продаж нет.</p>
        )}
      </div>
    </section>
  );
}

function DeadStockWidget({ items }: { items: DeadStockItem[] }) {
  return (
    <section className="rounded-3xl border border-rose-200/80 bg-rose-50/30 p-5 shadow-xs">
      <div className="mb-3 flex items-center justify-between border-b border-rose-100 pb-3">
        <h2 className="flex items-center gap-2 text-base font-black text-rose-900">
          <PackageX size={18} className="text-rose-600" />
          Товары без продаж за период
        </h2>
        <span className="text-xs font-semibold text-rose-600">По стоимости остатка</span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-3">
        {items.map((p) => (
          <div key={p.id} className="rounded-2xl border border-rose-100 bg-white p-3 shadow-2xs">
            <p className="text-xs font-bold text-slate-900 [overflow-wrap:anywhere]">{p.name}</p>
            <p className="mt-1 text-[11px] text-slate-500">
              Остаток:{" "}
              <span className="font-bold text-slate-800">
                {formatDashboardQuantity(p.stock_quantity)} {p.unit}
              </span>
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Цена за единицу: {toPriceFormat(p.price)}</p>
            <p className="mt-1 text-xs font-black text-rose-700">Оценка остатка: {toPriceFormat(p.stock_value ?? Number(p.stock_quantity) * Number(p.price))}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function ZoneSalesWidget({ items }: { items: ZoneSalesItem[] }) {
  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
      <h2 className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3 text-base font-black text-slate-900">
        <MapPin size={18} className="text-emerald-600" />
        Выручка по зонам доставки
      </h2>
      <div className="space-y-3">
        {items.length > 0 ? (
          items.map((z) => (
            <div key={z.zone_id ?? z.zone_name} className="space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs">
                <span className="min-w-0 font-bold text-slate-800 [overflow-wrap:anywhere]">{z.zone_name}</span>
                <span className="font-black text-slate-900 [overflow-wrap:anywhere]">
                  {toPriceFormat(z.total_amount)} ({z.orders_count} зак.)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-indigo-500"
                    style={{ width: `${Math.min(z.share_percent, 100)}%` }}
                  />
                </div>
                <span className="w-10 text-right text-[11px] font-bold text-slate-500">
                  {z.share_percent}%
                </span>
              </div>
            </div>
          ))
        ) : (
          <p className="text-xs text-slate-400">Нет данных по зонам за период</p>
        )}
      </div>
    </section>
  );
}

function PromoCodesAnalyticsWidget({ items }: { items: PromoCodeAnalyticsItem[] }) {
  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
      <h2 className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3 text-base font-black text-slate-900">
        <Tag size={18} className="text-purple-600" />
        Эффективность промокодов
      </h2>
      <div className="space-y-3">
        {items.length > 0 ? (
          items.map((p) => (
            <div
              key={p.code}
              className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-50 pb-2.5"
            >
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <span className="inline-block max-w-full rounded-md bg-purple-50 px-2 py-0.5 font-mono text-xs font-bold text-purple-700">
                  {p.code}
                </span>
                {p.name ? <p className="mt-0.5 text-[11px] text-slate-400">{p.name}</p> : null}
              </div>
              <div className="text-right">
                <p className="text-xs font-black text-slate-900">
                  {toPriceFormat(p.total_discount)}
                </p>
                <p className="text-[11px] text-slate-400">{p.uses_count} применений</p>
              </div>
            </div>
          ))
        ) : (
          <p className="text-xs text-slate-400">Промокоды не применялись за выбранный период</p>
        )}
      </div>
    </section>
  );
}

function LoyaltyAnalyticsWidget({ loyalty }: { loyalty?: any }) {
  const accrued = loyalty?.total_points_accrued ?? 0;
  const spent = loyalty?.total_points_spent ?? 0;

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
      <h2 className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3 text-base font-black text-slate-900">
        <Coins size={18} className="text-amber-500" />
        Экономика бонусов лояльности
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4">
          <p className="text-xs font-bold text-emerald-800">Начислено за период</p>
          <p className="mt-1.5 text-2xl font-black text-emerald-700">
            {accrued.toLocaleString("ru-RU")} Б
          </p>
          <p className="mt-1 text-[11px] text-slate-400">Кешбэк за заказы</p>
        </div>
        <div className="rounded-2xl border border-amber-100 bg-amber-50/50 p-4">
          <p className="text-xs font-bold text-amber-800">Списано до возвратов бонусов</p>
          <p className="mt-1.5 text-2xl font-black text-amber-700">
            {spent.toLocaleString("ru-RU")} Б
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Доля баллов в чистой оплате заказов периода: {loyalty?.points_payment_share_percent ?? 0}%
          </p>
        </div>
      </div>
    </section>
  );
}

function HourlyHeatmapWidget({ items }: { items: { hour: number; orders_count: number }[] }) {
  const maxH = Math.max(...items.map((i) => i.orders_count), 1);

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
      <h2 className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3 text-base font-black text-slate-900">
        <Clock size={18} className="text-emerald-600" />
        Активность по часам суток (00:00 - 23:00)
      </h2>
      <div
        className="flex h-36 items-end gap-1 overflow-x-auto pb-1 focus-visible:outline-2 focus-visible:outline-emerald-600 focus-visible:outline-offset-2"
        role="group"
        aria-label="Заказы по часам"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          if (event.currentTarget.scrollWidth <= event.currentTarget.clientWidth) return;
          event.preventDefault();
          event.currentTarget.scrollLeft += event.key === "ArrowRight" ? 40 : -40;
        }}
      >
        {items.map((i) => {
          const hPct = (i.orders_count / maxH) * 100;
          const label = `${i.hour}:00 — заказов: ${i.orders_count}`;
          return (
            <div
              key={i.hour}
              className="flex h-full min-w-3 flex-1 flex-col items-center gap-1"
              role="img"
              aria-label={label}
            >
              <div className="flex min-h-0 w-full flex-1 items-end">
                <div
                  className="w-full cursor-help rounded-t bg-cyan-500 transition hover:bg-cyan-600"
                  style={{ height: `${hPct}%` }}
                  title={label}
                />
              </div>
              <span className="shrink-0 text-[9px] font-medium text-slate-400">{i.hour}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function RecentOrdersWidget({
  orders,
  loading,
  newOrdersCount,
  periodLabel,
}: {
  orders: AdminDashboardResponse["recent_orders"] | null;
  loading: boolean;
  newOrdersCount: number;
  periodLabel: string;
}) {
  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs sm:p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-black text-slate-900">Заказы</h2>
          <span
            className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
              newOrdersCount > 0 ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-500"
            }`}
          >
            Новые: {newOrdersCount.toLocaleString("ru-RU")}
          </span>
          <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
            {periodLabel}
          </span>
        </div>
        <Link
          href={ROUTES.ADMIN_ORDERS}
          className="text-xs font-bold text-emerald-600 hover:text-emerald-700"
        >
          Все заказы ➔
        </Link>
      </div>

      {loading && <p role="status" className="sr-only">Загрузка заказов…</p>}
      {orders === null ? (
        <p className="py-4 text-sm text-rose-700">Не удалось загрузить заказы за выбранный период.</p>
      ) : orders.length > 0 ? (
        <div className="divide-y divide-slate-100">
          {orders.map((o) => (
            <Link
              key={o.id}
              href={`${ROUTES.ADMIN_ORDERS}/${o.id}`}
              className="group -mx-2.5 flex items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 transition hover:bg-slate-50"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="max-w-full break-all text-xs font-bold text-slate-900 transition group-hover:text-emerald-700">
                    #{o.order_number}
                  </p>
                  <OrderStatusBadge status={o.status} size="sm" />
                </div>
                <p className="text-[10px] text-slate-400">
                  {o.created_at
                    ? new Date(o.created_at).toLocaleString("ru-RU", {
                        timeZone: "Europe/Moscow",
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "ID: " + o.id}
                </p>
              </div>
              <span className="shrink-0 whitespace-nowrap text-xs font-black text-slate-900">
                {toPriceFormat(o.final_price)}
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="py-8 text-center text-xs text-slate-400">Нет доступных заказов</div>
      )}
    </section>
  );
}

function LowStockWidget({ lowStock }: { lowStock: AdminLowStockResponse }) {
  return (
    <section className="min-w-0 rounded-3xl border border-border bg-bg-primary p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-2 border-b border-border pb-2">
        <h2 className="flex flex-wrap items-center gap-2 text-base font-bold">
          Малый остаток
          <span className="rounded-xl bg-accent-light px-2 py-1 text-xs font-bold text-accent-hover">
            {lowStock.total} шт.
          </span>
        </h2>
        <Link
          href={ROUTES.ADMIN_PRODUCTS + "?low_stock=true&is_active=true"}
          className="inline-flex min-h-11 items-center text-sm font-bold text-accent-primary"
        >
          Все <ChevronRight size={16} aria-hidden />
        </Link>
      </div>
      <div className="divide-y divide-border">
        {lowStock.total === 0 && (
          <p className="py-3 text-sm text-text-secondary">Пополнение пока не требуется</p>
        )}
        {lowStock.items.slice(0, 5).map((p) => (
          <Link key={p.id} href={ROUTES.ADMIN_PRODUCT_EDIT(p.id)} prefetch={false} className="flex items-center gap-2 py-3 text-sm hover:text-accent-primary">
            <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-bg-secondary text-text-secondary">
              <Thumbnail src={p.preview_image_url} size={44} fit="contain"><Package size={20} aria-hidden /></Thumbnail>
            </span>
            <span className="line-clamp-2 min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{p.name}</span>
            <strong className="max-w-[40%] text-right text-accent-hover [overflow-wrap:anywhere]">
              {formatDashboardQuantity(p.stock_quantity)} {p.unit}
            </strong>
            <ChevronRight size={16} aria-hidden className="shrink-0 text-text-secondary" />
          </Link>
        ))}
      </div>
    </section>
  );
}

function MarketBasketWidget({ items }: { items: any[] }) {
  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
      <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
        <h2 className="flex items-center gap-2 text-base font-black text-slate-900">
          <HeartHandshake size={18} className="text-indigo-600" />
          Часто покупают вместе
        </h2>
      </div>
      <div className="space-y-2.5">
        {items.map((pair, idx) => (
          <div
            key={idx}
            className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs"
          >
            <div className="flex min-w-0 items-center gap-2 pr-3">
              <span className="font-bold text-slate-900 [overflow-wrap:anywhere]">{pair.product_a}</span>
              <span className="font-black text-slate-400">+</span>
              <span className="font-bold text-slate-900 [overflow-wrap:anywhere]">{pair.product_b}</span>
            </div>
            <span className="shrink-0 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-black text-indigo-700">
              {formatOrderCount(pair.frequency)}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function RfmSegmentationWidget({ rfm }: { rfm?: any }) {
  const segments = [
    {
      label: "VIP / Чемпионы",
      count: rfm?.vip_count ?? 0,
      desc: "Суммарно от 10 000 ₽ или 5+ заказов",
      color: "border-amber-200 bg-amber-50/40 text-amber-900",
    },
    {
      label: "Постоянные (Regular)",
      count: rfm?.regular_count ?? 0,
      desc: "Совершили 2-4 покупки",
      color: "border-emerald-200 bg-emerald-50/40 text-emerald-900",
    },
    {
      label: "Новички",
      count: rfm?.newbies_count ?? 0,
      desc: "Сделали первый заказ",
      color: "border-blue-200 bg-blue-50/40 text-blue-900",
    },
    {
      label: "В зоне риска (Спящие)",
      count: rfm?.at_risk_count ?? 0,
      desc: "Без покупок > 21 дня",
      color: "border-rose-200 bg-rose-50/40 text-rose-900",
    },
  ];

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
      <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
        <h2 className="flex items-center gap-2 text-base font-black text-slate-900">
          <Crown size={18} className="text-amber-500" />
          RFM-сегментация покупателей
        </h2>
        <span className="text-xs font-medium text-slate-400">По заказам до конца периода</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {segments.map((s) => (
          <div key={s.label} className={`rounded-2xl border p-4 shadow-2xs ${s.color}`}>
            <p className="text-xs leading-tight font-bold">{s.label}</p>
            <p className="mt-2 text-2xl font-black">{s.count}</p>
            <p className="mt-1 text-[11px] opacity-75">{s.desc}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function SubstitutionSplitWidget({ items }: { items: any[] }) {
  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
      <h2 className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3 text-base font-black text-slate-900">
        <Shuffle size={18} className="text-emerald-600" />
        Политика замен при сборке
      </h2>
      <div className="space-y-3">
        {items.map((item) => (
          <div key={item.policy} className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-slate-800">{item.label}</span>
              <span className="text-slate-900">
                {formatOrderCount(item.count)} ({item.share_percent}%)
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-teal-500"
                style={{ width: `${Math.min(item.share_percent, 100)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function RetentionCohortWidget({ cohorts }: { cohorts: any[] }) {
  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
      <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
        <h2 className="flex items-center gap-2 text-base font-black text-slate-900">
          <Users size={18} className="text-emerald-600" />
          Когортный анализ удержания (Retention Cohorts)
        </h2>
        <span className="text-xs font-medium text-slate-400">Повторные покупки по месяцам</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-center text-xs">
          <thead>
            <tr className="border-b border-slate-100 text-[11px] font-bold text-slate-400 uppercase">
              <th className="pb-2 text-left font-medium">Когорта первой покупки</th>
              <th className="pb-2 font-medium">База</th>
              <th className="pb-2 font-medium">M0 (Старт)</th>
              <th className="pb-2 font-medium">M1 (+1 мес)</th>
              <th className="pb-2 font-medium">M2 (+2 мес)</th>
              <th className="pb-2 font-medium">M3 (+3 мес)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {cohorts.length === 0 ? <tr><td colSpan={6} className="py-5 text-slate-500">Нет данных для когортного анализа.</td></tr> : null}
            {cohorts.map((c) => (
              <tr key={c.cohort_name} className="transition hover:bg-slate-50">
                <td className="py-2.5 text-left font-bold text-slate-900">{c.cohort_name}</td>
                <td className="py-2.5 font-semibold text-slate-600">{c.users_count} чел.</td>
                <td className="py-2.5">
                  <span className="rounded-lg bg-emerald-600 px-2 py-0.5 font-bold text-white">
                    {c.m0}%
                  </span>
                </td>
                <td className="py-2.5">
                  <span
                    className={`rounded-lg px-2 py-0.5 font-bold ${c.m1 > 0 ? "bg-emerald-100 text-emerald-800" : "text-slate-300"}`}
                  >
                    {c.m1 != null ? `${c.m1}%` : "—"}
                  </span>
                </td>
                <td className="py-2.5">
                  <span
                    className={`rounded-lg px-2 py-0.5 font-bold ${c.m2 > 0 ? "bg-emerald-50 text-emerald-700" : "text-slate-300"}`}
                  >
                    {c.m2 != null ? `${c.m2}%` : "—"}
                  </span>
                </td>
                <td className="py-2.5">
                  <span
                    className={`rounded-lg px-2 py-0.5 font-bold ${c.m3 > 0 ? "bg-emerald-50 text-emerald-700" : "text-slate-300"}`}
                  >
                    {c.m3 != null ? `${c.m3}%` : "—"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TopStockAlertsWidget({ items }: { items: any[] }) {
  return (
    <section className="rounded-3xl border border-amber-200/80 bg-white p-5 shadow-xs">
      <div className="mb-3 flex items-center justify-between border-b border-amber-100 pb-3">
        <h2 className="flex items-center gap-2 text-base font-black text-slate-900">
          <BellRing size={18} className="text-amber-500" />
          Лист ожидания (Топ запросов «Сообщить о поступлении»)
        </h2>
        <span className="text-xs font-semibold text-amber-700">Ждут пополнения</span>
      </div>
      <div className="space-y-2">
        {items.map((item) => (
          <div
            key={item.product_id}
            className="flex items-center justify-between border-b border-slate-50 py-2 text-xs"
          >
            <span className="line-clamp-1 pr-2 font-bold text-slate-800">{item.product_name}</span>
            <span className="shrink-0 rounded-lg bg-amber-50 px-2 py-0.5 font-black text-amber-800">
              В очереди — {item.waiting_users_count}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function CouriersRatingWidget({ couriers, totalTips }: { couriers: any[]; totalTips?: any }) {
  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
      <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-black text-slate-900">
            <Award size={18} className="text-emerald-600" />
            Курьеры и чаевые
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Всего чаевых за период: {totalTips != null ? toPriceFormat(totalTips) : "Нет данных"}
          </p>
        </div>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
          Завершённые доставки
        </span>
      </div>
      <div className="space-y-3">
        {couriers.map((c) => (
          <div
            key={c.id}
            className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 text-xs"
          >
            <div>
              <p className="flex items-center gap-1.5 font-bold text-slate-900">
                {c.name}
                <span className="text-[11px] font-black text-amber-500">{c.rating != null ? `★ ${c.rating}` : ""}</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Выполнено доставок — {c.delivered_orders_count}
              </p>
            </div>
            <div className="text-right">
              <span className="text-xs font-black text-emerald-700">
                {c.tips_amount != null ? `+${toPriceFormat(c.tips_amount)}` : "Нет данных"}
              </span>
              <p className="text-[10px] text-slate-400">чаевые</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
