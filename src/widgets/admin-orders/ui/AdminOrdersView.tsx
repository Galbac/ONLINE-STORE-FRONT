"use client";

import { PaginationFooter } from "@/shared/ui/pagination";
import { AdminAutoFiltersForm, AdminTableCell as TableCell } from "@/shared/ui";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Download, Eye, Phone, Search, ChevronRight } from "lucide-react";
import { adminOrderApi, type AdminOrderListItemResponse, type AdminOrderListParams, type AdminOrderListResponse } from "@/entities/admin-order";
import { getStoredAdminAccessToken } from "@/shared/api";
import { useVisibleRefresh } from "@/shared/lib/hooks";
import { ROUTES } from "@/shared/config";
import { OrderStatusBadge, PaymentStatusBadge, SyncStatusBadge } from "@/shared/ui";
import { formatPhoneMask } from "@/shared/lib/format/phone";
import {
  toPriceFormat,
  formatDeliveryType,
  formatPaymentMethod,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  SYNC_STATUS_LABELS,
  DELIVERY_TYPE_LABELS,
} from "@/shared/lib/format";

export interface AdminOrderFilters {
  date_from: string;
  date_to: string;
  delivery_type: string;
  limit: string;
  page: string;
  payment_status: string;
  q: string;
  status: string;
  sync_status: string;
}

interface AdminOrdersViewProps {
  filters: AdminOrderFilters;
  orders: AdminOrderListResponse;
  params: AdminOrderListParams;
}

export const AdminOrdersView = ({ filters, orders: initialOrders, params }: AdminOrdersViewProps) => {
  const [updated, setUpdated] = useState<{ initial: AdminOrderListResponse; data: AdminOrderListResponse } | null>(null);
  const orders = updated?.initial === initialOrders ? updated.data : initialOrders;
  const refreshFailed = useVisibleRefresh(async (signal) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    const data = await adminOrderApi.getList(params, token, signal);
    if (!signal.aborted && token === getStoredAdminAccessToken()) {
      setUpdated({ initial: initialOrders, data });
    }
  }, true, 15_000, "staff-orders");

  return (
    <div className="space-y-3 md:space-y-6">
      {refreshFailed && <p role="status" className="text-sm text-amber-800">Не удалось обновить список заказов. Повторим автоматически.</p>}
      <section className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Заказы <small className="shift-count md:hidden">{orders.total}</small></h1>
          <p className="text-text-secondary mt-2 hidden md:block">
            Поиск, фильтры, оплата, доставка и статусы синхронизации 1С.
          </p>
        </div>
        <a
          href="/api/admin/orders/export"
          target="_blank"
          download
          aria-label="Экспорт заказов в CSV"
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-xs font-bold text-accent-primary shadow-xs md:bg-emerald-600 md:text-white md:hover:bg-emerald-700 transition active:scale-95"
        >
          <Download size={15} /><span className="hidden md:inline">Экспорт в Excel (CSV)</span>
        </a>
      </section>

      <section className="hidden gap-4 md:grid md:grid-cols-3">
        <SummaryCard label="Всего найдено" value={orders.total.toLocaleString("ru-RU")} />
        <SummaryCard label="На странице" value={orders.items.length.toLocaleString("ru-RU")} />
        <SummaryCard label="Страниц" value={(orders.pages || 1).toLocaleString("ru-RU")} />
      </section>

      <OrdersFilters filters={filters} />

      <section className="border-border bg-bg-primary shadow-soft overflow-hidden rounded-lg border">
        <div className="border-border hidden flex-wrap items-center justify-between gap-3 border-b p-4 md:flex">
          <div>
            <h2 className="text-text-primary font-bold">Список заказов</h2>
            <p className="text-text-secondary mt-1 text-sm">
              Страница {orders.page} из {orders.pages || 1}
            </p>
          </div>
          <span className="text-text-secondary text-sm font-bold">
            {orders.items.length} из {orders.total}
          </span>
        </div>

        {orders.items.length > 0 ? (
          <>
          <ul className="shift-orders md:hidden">
            {orders.items.map(order => (
              <li key={order.id} className="relative">
                <Link className="block space-y-2 p-4 active:bg-bg-hover" href={ROUTES.ADMIN_ORDER(order.id)} prefetch={false}>
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <b>{order.order_number}</b>
                    <strong>{toPriceFormat(order.final_price)}</strong>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <OrderStatusBadge status={order.status} />
                    <PaymentStatusBadge status={order.payment_status} />
                  </div>
                  <p className="text-xs text-text-muted">{formatDate(order.created_at)} · {formatDeliveryType(order.delivery_type)}</p>
                  <div className="flex min-h-11 items-center gap-2 border-t border-border pr-14 pt-2 text-sm">
                    <span className="truncate font-semibold">{order.customer_name}</span><ChevronRight size={16} />
                  </div>
                </Link>
                {order.customer_phone && (
                  <a href={`tel:${order.customer_phone.replace(/[^+0-9]/g, "")}`}
                    aria-label={`Позвонить покупателю по заказу ${order.order_number}`}
                    className="absolute right-4 bottom-3 grid size-11 place-items-center rounded-full bg-accent-light text-accent-primary">
                    <Phone size={19} />
                  </a>
                )}
              </li>
            ))}
          </ul>
          <div className="@container hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left @max-5xl:block">
              <thead className="bg-bg-secondary text-text-muted text-xs uppercase @max-5xl:sr-only">
                <tr>
                  <TableHeader>Заказ</TableHeader>
                  <TableHeader>Клиент</TableHeader>
                  <TableHeader>Сумма</TableHeader>
                  <TableHeader>Статус</TableHeader>
                  <TableHeader>Оплата</TableHeader>
                  <TableHeader>Получение</TableHeader>
                  <TableHeader>Синхронизация 1С</TableHeader>
                  <TableHeader>Создан</TableHeader>
                  <TableHeader><span className="sr-only">Действия</span></TableHeader>
                </tr>
              </thead>
              <tbody className="@max-5xl:block">
                {orders.items.map((order) => (
                  <OrderRow key={order.id} order={order} />
                ))}
              </tbody>
            </table>
          </div>
          </>
        ) : (
          <p className="text-text-secondary p-5">По выбранным фильтрам заказы не найдены.</p>
        )}

        <PaginationFooter list={orders} />
      </section>
    </div>
  );
};

const SummaryCard = ({ label, value }: { label: string; value: string }) => {
  return (
    <article className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
      <p className="text-text-secondary text-sm">{label}</p>
      <p className="text-text-primary mt-2 text-2xl font-bold">{value}</p>
    </article>
  );
};

export const OrdersFilters = ({ filters, error }: { filters: AdminOrderFilters; error?: string }) => {
  return (
    <AdminAutoFiltersForm error={error} shortcuts={[
      { field: "status", value: "new", label: "Новые" },
      { field: "status", value: "assembling", label: "Сборка" },
      { field: "status", value: "delivering", label: "В пути" },
      { field: "status", value: "created", label: "Созданы" },
      { field: "delivery_type", value: "pickup", label: "Самовывоз" },
    ]} mobileFilters={filters} action={ROUTES.ADMIN_ORDERS} resetHref={ROUTES.ADMIN_ORDERS}>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-8">
        <label className="md:col-span-2">
          <span className="mb-2 block text-sm font-bold">Поиск</span>
          <span className="border-border focus-within:border-accent-primary flex h-11 items-center gap-2 rounded-lg border px-3 transition">
            <Search className="text-text-muted shrink-0" size={18} />
            <input
              className="placeholder:text-text-muted min-w-0 flex-1 bg-transparent text-sm outline-none"
              defaultValue={filters.q}
              name="q"
              placeholder="Номер, телефон, email, имя"
              type="search"
            />
          </span>
        </label>

        <FilterSelect
          defaultValue={filters.status}
          label="Статус заказа"
          name="status"
          options={Object.entries(ORDER_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
        />
        <FilterSelect
          defaultValue={filters.payment_status}
          label="Статус оплаты"
          name="payment_status"
          options={Object.entries(PAYMENT_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
        />
        <FilterSelect
          defaultValue={filters.delivery_type}
          label="Способ доставки"
          name="delivery_type"
          options={["delivery", "pickup"].map((value) => ({ value, label: DELIVERY_TYPE_LABELS[value]! }))}
        />
        <FilterSelect
          defaultValue={filters.sync_status}
          label="Синхронизация 1С"
          name="sync_status"
          options={Object.entries(SYNC_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
        />
        <FilterInput
          defaultValue={filters.date_from}
          label="Дата от"
          name="date_from"
          type="date"
        />
        <FilterInput defaultValue={filters.date_to} label="Дата до" name="date_to" type="date" />
      </div>
    </AdminAutoFiltersForm>
  );
};

interface FilterInputProps {
  defaultValue: string;
  label: string;
  name: string;
  placeholder?: string;
  type?: "date" | "search" | "text";
}

interface FilterSelectProps {
  defaultValue?: string | null;
  label: string;
  name: string;
  options: Array<{ label: string; value: string }>;
  allLabel?: string;
}

const FilterSelect = ({
  allLabel = "Все",
  defaultValue,
  label,
  name,
  options,
}: FilterSelectProps) => {
  return (
    <label className="block">
      <span className="text-text-secondary mb-2 block text-xs font-bold">{label}</span>
      <select
        className="border-border bg-bg-primary focus:border-accent-primary h-11 w-full rounded-lg border px-3 text-sm font-medium outline-none cursor-pointer"
        defaultValue={defaultValue ?? ""}
        name={name}
      >
        <option value="">{allLabel}</option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  );
};

const FilterInput = ({
  defaultValue,
  label,
  name,
  placeholder = "Статус",
  type = "text",
}: FilterInputProps) => {
  return (
    <label>
      <span className="mb-2 block text-sm font-bold">{label}</span>
      <input
        className="border-border focus:border-accent-primary placeholder:text-text-muted h-11 w-full rounded-lg border bg-transparent px-3 text-sm transition outline-none"
        defaultValue={defaultValue}
        name={name}
        placeholder={type === "date" ? undefined : placeholder}
        type={type}
      />
    </label>
  );
};

const OrderRow = ({ order }: { order: AdminOrderListItemResponse }) => {
  return (
    <tr className="border-border border-t align-top @max-5xl:grid @max-5xl:grid-cols-2 @max-5xl:items-start @max-5xl:gap-3 @max-5xl:p-3 @xl:grid-cols-4">
      <TableCell className="@xl:col-span-2">
        <Link
          prefetch={false}
          className="hover:text-accent-primary inline-block font-bold transition @max-5xl:py-1 @max-5xl:text-emerald-800 @5xl:max-w-44"
          href={ROUTES.ADMIN_ORDER(order.id)}
        >
          {order.order_number}
        </Link>
        <p className="text-text-muted mt-1 text-xs">Номер: {order.id}</p>
      </TableCell>
      <TableCell className="@max-5xl:col-span-2 @max-xl:row-start-2">
        <p className="text-text-primary font-bold @5xl:max-w-[220px] @5xl:truncate">{order.customer_name}</p>
        <p className="text-text-muted mt-1 text-xs">{formatPhoneMask(order.customer_phone)}</p>
      </TableCell>
      <TableCell className="@max-5xl:py-1 @max-5xl:text-right @max-5xl:font-bold">{toPriceFormat(order.final_price)}</TableCell>
      <TableCell label="Статус заказа">
        <OrderStatusBadge status={order.status} className="@max-5xl:max-w-full @max-5xl:whitespace-normal" />
      </TableCell>
      <TableCell label="Оплата">
        <PaymentStatusBadge status={order.payment_status} className="@max-5xl:max-w-full @max-5xl:whitespace-normal" />
        <p className="text-text-muted mt-1 text-xs">{formatPaymentMethod(order.payment_method)}</p>
      </TableCell>
      <TableCell label="Получение">{formatDeliveryType(order.delivery_type)}</TableCell>
      <TableCell label="Синхронизация 1С">
        <SyncStatusBadge status={order.sync_status} className="@max-5xl:max-w-full @max-5xl:whitespace-normal" />
      </TableCell>
      <TableCell label="Создан">{formatDate(order.created_at)}</TableCell>
      <TableCell className="@max-5xl:self-end @max-5xl:text-right @xl:col-end-5">
        <Link
          prefetch={false}
          aria-label={`Открыть заказ ${order.order_number}`}
          className="border-border hover:bg-bg-hover inline-flex h-11 w-full items-center justify-center gap-1 rounded-lg border transition @max-5xl:text-xs @max-5xl:font-bold @5xl:size-9"
          href={ROUTES.ADMIN_ORDER(order.id)}
        >
          <Eye size={17} />
          <span className="@5xl:hidden">Открыть</span>
        </Link>
      </TableCell>
    </tr>
  );
};

const TableHeader = ({ children }: { children?: ReactNode }) => {
  return <th className="px-4 py-3 font-bold">{children}</th>;
};


const formatDate = (value: string): string => {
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
