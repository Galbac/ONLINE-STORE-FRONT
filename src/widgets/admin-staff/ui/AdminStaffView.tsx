"use client";

import { storeName, type StaffStores } from "@/features/staff-store";
import { AdminDeleteRowButton } from "@/features/admin-delete-row";
import { AdminRowSummary } from "@/shared/ui/admin-table-cell/AdminRowSummary";
import { PaginationFooter } from "@/shared/ui/pagination";
import { AdminAutoFiltersForm, AdminTableCell as TableCell } from "@/shared/ui";
import type { ReactNode } from "react";
import Link from "next/link";
import { Eye, Plus, Search } from "lucide-react";
import type {
  AdminRoleResponse,
  AdminStaffListItemResponse,
  AdminStaffListResponse,
} from "@/entities/admin-staff";
import { ROUTES } from "@/shared/config";
import { formatPhoneMask } from "@/shared/lib/format/phone";

type RoleOption = Pick<AdminRoleResponse, "code" | "name">;

export interface AdminStaffFilters {
  is_active: string;
  limit: string;
  page: string;
  q: string;
  role: string;
  assigned_pickup_point_id: string;
}

interface AdminStaffViewProps {
  stores: StaffStores;
  actorStore?: number | null;
  canDelete: boolean;
  currentUserId: number;
  filters: AdminStaffFilters;
  roles: RoleOption[];
  staff: AdminStaffListResponse;
}

export const AdminStaffView = ({ filters, roles, staff, canDelete, currentUserId, stores, actorStore }: AdminStaffViewProps) => {
  return (
    <div className="space-y-3 md:space-y-6">
      <section className="shift-list-head flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Сотрудники</h1>
            <small role="status" className="shift-count" aria-label={`Найдено сотрудников ${staff.total}`}>{staff.total.toLocaleString("ru-RU")}</small>
          </div>
          <p className="text-text-secondary mt-2 hidden md:block">
            Администраторы, менеджеры, сборщики, курьеры и доступы по ролям.
          </p>
        </div>
        <Link
          prefetch={false}
          className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 items-center gap-2 rounded-lg px-4 text-sm font-bold transition"
          href={ROUTES.ADMIN_STAFF_CREATE}
        >
          <Plus size={18} />
          Создать
        </Link>
      </section>

      <StaffFilters filters={filters} roles={roles} stores={actorStore ? null : stores} />

      <section className="border-border bg-bg-primary shadow-soft overflow-hidden rounded-lg border">
        <div className="border-border hidden flex-wrap items-center justify-between gap-3 border-b p-4 lg:flex">
          <div>
            <h2 className="text-text-primary font-bold">Список сотрудников</h2>
            <p className="text-text-secondary mt-1 text-sm">
              Страница {staff.page} из {staff.pages || 1}
            </p>
          </div>
          <span className="text-text-secondary text-sm font-bold">
            {staff.items.length} из {staff.total}
          </span>
        </div>

        {staff.items.length > 0 ? (
          <div className="@container overflow-x-auto">
            <table className="w-full border-collapse text-left @max-5xl:block">
              <thead className="@max-5xl:sr-only bg-bg-secondary text-text-muted text-xs uppercase">
                <tr>
                  <TableHeader>Сотрудник</TableHeader>
                  <TableHeader>Контакты</TableHeader>
                  <TableHeader>Роль</TableHeader>
                  <TableHeader>Активность</TableHeader>
                  <TableHeader>Блокировка</TableHeader>
                  <TableHeader>Создан</TableHeader>
                  <TableHeader><span className="sr-only">Действия</span></TableHeader>
                </tr>
              </thead>
              <tbody className="@max-5xl:block">
                {staff.items.map((staffItem) => (
                  <StaffRow store={storeName(stores, staffItem.assigned_pickup_point_id)} key={staffItem.id} roles={roles} staffItem={staffItem}
                    canDelete={canDelete && staffItem.id !== currentUserId}
                    lastOnPage={staff.items.length === 1 && staff.page > 1} />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-text-secondary p-5">По выбранным фильтрам сотрудники не найдены.</p>
        )}

        <PaginationFooter list={staff} />
      </section>
    </div>
  );
};

const StaffFilters = ({
  stores,
  filters,
  roles,
}: {
  stores: StaffStores;
  filters: AdminStaffFilters;
  roles: RoleOption[];
}) => {
  return (
    <AdminAutoFiltersForm mobileFilters={filters} action={ROUTES.ADMIN_STAFF} resetHref={ROUTES.ADMIN_STAFF}>
      <div className={stores ? "grid gap-3 md:grid-cols-2 xl:grid-cols-5" : "grid gap-3 md:grid-cols-2 xl:grid-cols-4"}>
        <label className="xl:col-span-2">
          <span className="mb-2 block text-sm font-bold">Поиск</span>
          <span className="border-border focus-within:border-accent-primary flex h-11 items-center gap-2 rounded-lg border px-3 transition">
            <Search className="text-text-muted shrink-0" size={18} />
            <input
              className="placeholder:text-text-muted min-w-0 flex-1 bg-transparent text-sm outline-none"
              defaultValue={filters.q}
              name="q"
              placeholder="Имя, телефон, email"
              type="search"
            />
          </span>
        </label>

        {stores && (
          <FilterSelect defaultValue={filters.assigned_pickup_point_id} label="Магазин" name="assigned_pickup_point_id">
            <option value="">Все магазины</option>
            {stores.map(point => <option key={point.id} value={point.id}>{point.label}</option>)}
          </FilterSelect>
        )}
        <FilterSelect defaultValue={filters.role} label="Роль" name="role">
          <option value="">Все роли</option>
          {roles.map((role) => (
            <option key={role.code} value={role.code}>
              {role.name}
            </option>
          ))}
        </FilterSelect>

        <FilterSelect defaultValue={filters.is_active} label="Активность" name="is_active">
          <option value="">Все</option>
          <option value="true">Активные</option>
          <option value="false">Неактивные</option>
        </FilterSelect>
      </div>
    </AdminAutoFiltersForm>
  );
};

const StaffRow = ({
  store,
  roles,
  staffItem,
  canDelete,
  lastOnPage,
}: {
  canDelete: boolean;
  lastOnPage: boolean;
  roles: RoleOption[];
  staffItem: AdminStaffListItemResponse;
  store: string;
}) => {
  return (
    <tr className="border-border border-t align-top @max-5xl:grid @max-5xl:grid-cols-2 @max-5xl:items-start @max-5xl:gap-3 @max-5xl:p-3 @xl:grid-cols-4">
      <AdminRowSummary title={staffItem.name} href={ROUTES.ADMIN_STAFF_DETAILS(staffItem.id)}>
        {getRoleName(roles, staffItem.role)} · {store} · {staffItem.is_blocked ? "Заблокирован" : staffItem.is_active ? "Активен" : "Неактивен"}
      </AdminRowSummary>
      <TableCell className="@max-5xl:col-span-2">
        <Link
          prefetch={false}
          className="hover:text-accent-primary block font-bold transition @max-5xl:py-1 @max-5xl:text-emerald-800 @5xl:max-w-[240px] @5xl:truncate"
          href={ROUTES.ADMIN_STAFF_DETAILS(staffItem.id)}
        >
          {staffItem.name}
        </Link>
        <p className="text-text-muted mt-1 text-xs">Номер: {staffItem.id}</p>
      </TableCell>
      <TableCell label="Контакты" className="@max-5xl:col-span-2">
        <p className="text-text-primary font-bold">{formatPhoneMask(staffItem.phone)}</p>
        <p className="text-text-muted mt-1 text-xs">{staffItem.email ?? "-"}</p>
      </TableCell>
      <TableCell label="Роль">
        {getRoleName(roles, staffItem.role)}
        <span className="mt-1 block text-xs text-text-secondary [overflow-wrap:anywhere]">{store}</span>
      </TableCell>
      <TableCell label="Активность">
        <StatusPill active={staffItem.is_active} falseLabel="Неактивен" trueLabel="Активен" />
      </TableCell>
      <TableCell label="Блокировка">
        <StatusPill
          active={!staffItem.is_blocked}
          falseLabel="Да"
          trueLabel="Нет"
        />
      </TableCell>
      <TableCell label="Создан" className="whitespace-nowrap">{formatDate(staffItem.created_at)}</TableCell>
      <TableCell className="@max-5xl:col-span-2 @max-5xl:self-end @max-5xl:text-right @xl:col-end-5">
        <div className="flex items-start gap-2 @max-5xl:justify-end">
          <Link
            prefetch={false}
            aria-label={`Открыть сотрудника ${staffItem.name}`}
            className="border-border hover:bg-bg-hover inline-flex size-11 items-center justify-center rounded-lg border transition @5xl:size-9"
            href={ROUTES.ADMIN_STAFF_DETAILS(staffItem.id)}
          >
            <Eye size={17} />
          </Link>
          {canDelete && <AdminDeleteRowButton entity="staff" id={staffItem.id} name={staffItem.name} lastOnPage={lastOnPage} />}
        </div>
      </TableCell>
    </tr>
  );
};

interface FilterSelectProps {
  children: ReactNode;
  defaultValue: string;
  label: string;
  name: string;
}

const FilterSelect = ({ children, defaultValue, label, name }: FilterSelectProps) => {
  return (
    <label>
      <span className="mb-2 block text-sm font-bold">{label}</span>
      <select
        className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
        defaultValue={defaultValue}
        name={name}
      >
        {children}
      </select>
    </label>
  );
};

const StatusPill = ({
  active,
  falseLabel,
  trueLabel,
}: {
  active: boolean;
  falseLabel: string;
  trueLabel: string;
}) => {
  return (
    <span
      className={
        active
          ? "text-success inline-flex rounded-lg bg-green-50 px-2.5 py-1 text-xs font-bold"
          : "text-error inline-flex rounded-lg bg-red-50 px-2.5 py-1 text-xs font-bold"
      }
    >
      {active ? trueLabel : falseLabel}
    </span>
  );
};

const TableHeader = ({ children }: { children?: ReactNode }) => {
  return <th className="px-4 py-3 font-bold">{children}</th>;
};


const getRoleName = (roles: RoleOption[], code: string): string => {
  return roles.find((role) => role.code === code)?.name ?? code;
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
