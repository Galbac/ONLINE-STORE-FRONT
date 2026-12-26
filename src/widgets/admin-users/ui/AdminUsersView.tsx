"use client";

import { PaginationFooter } from "@/shared/ui/pagination";
import { AdminAutoFiltersForm, AdminTableCell as TableCell } from "@/shared/ui";
import type { ReactNode } from "react";
import Link from "next/link";
import { Eye, Phone, Search } from "lucide-react";
import type { AdminUserListItemResponse, AdminUserListResponse } from "@/entities/admin-user";
import { ROUTES } from "@/shared/config";
import { formatPhoneMask } from "@/shared/lib/format/phone";
import { toPriceFormat } from "@/shared/lib/format";

export interface AdminUserFilters {
  is_active: string;
  is_blocked: string;
  limit: string;
  page: string;
  q: string;
}

interface AdminUsersViewProps {
  filters: AdminUserFilters;
  users: AdminUserListResponse;
}

export const AdminUsersView = ({ filters, users }: AdminUsersViewProps) => {
  return (
    <div className="space-y-3 md:space-y-6">
      <section>
        <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Покупатели <small className="shift-count md:hidden">{users.total}</small></h1>
        <p className="text-text-secondary mt-2 hidden md:block">
          Покупатели, контакты, активность, блокировки и статистика заказов.
        </p>
      </section>

      <section className="hidden gap-4 md:grid md:grid-cols-3">
        <SummaryCard label="Всего найдено" value={users.total.toLocaleString("ru-RU")} />
        <SummaryCard label="На странице" value={users.items.length.toLocaleString("ru-RU")} />
        <SummaryCard label="Страниц" value={(users.pages || 1).toLocaleString("ru-RU")} />
      </section>

      <UsersFilters filters={filters} />

      <section className="border-border bg-bg-primary shadow-soft overflow-hidden rounded-lg border">
        <div className="border-border hidden md:flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <div>
            <h2 className="text-text-primary font-bold">Список покупателей</h2>
            <p className="text-text-secondary mt-1 text-sm">
              Страница {users.page} из {users.pages || 1}
            </p>
          </div>
          <span className="text-text-secondary text-sm font-bold">
            {users.items.length} из {users.total}
          </span>
        </div>

        {users.items.length > 0 ? (
          <>
          <ul className="divide-y divide-border md:hidden">
            {users.items.map(user => (
              <li key={user.id} className="flex items-center gap-2 px-4">
                <Link href={ROUTES.ADMIN_USER(user.id)} prefetch={false} className="min-w-0 flex-1 space-y-1 py-4 [overflow-wrap:anywhere]">
                  <b>{user.name}</b>
                  {user.is_blocked && <span className="ml-2 text-xs text-error">Заблокирован</span>}
                  {!user.is_active && <span className="ml-2 text-xs text-text-muted">Неактивен</span>}
                  <p className="text-sm">{formatPhoneMask(user.phone)}</p>
                  <p className="text-xs text-text-muted">Заказов без отмен · {user.orders_count} · {toPriceFormat(user.total_spent)}</p>
                </Link>
                {user.phone && <a aria-label={`Позвонить · ${user.name}`} href={`tel:${user.phone.replace(/[^+0-9]/g, "")}`}
                  className="grid size-11 place-items-center rounded-full bg-accent-light text-accent-primary"><Phone size={18} /></a>}
              </li>
            ))}
          </ul>
          <div className="@container hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left @max-5xl:block">
              <thead className="@max-5xl:sr-only bg-bg-secondary text-text-muted text-xs uppercase">
                <tr>
                  <TableHeader>Покупатель</TableHeader>
                  <TableHeader>Контакты</TableHeader>
                  <TableHeader>Активность</TableHeader>
                  <TableHeader>Блокировка</TableHeader>
                  <TableHeader>Заказы без отмен</TableHeader>
                  <TableHeader>Оплачено за вычетом возвратов</TableHeader>
                  <TableHeader>Регистрация</TableHeader>
                  <TableHeader><span className="sr-only">Действия</span></TableHeader>
                </tr>
              </thead>
              <tbody className="@max-5xl:block">
                {users.items.map((user) => (
                  <UserRow key={user.id} user={user} />
                ))}
              </tbody>
            </table>
          </div>
          </>
        ) : (
          <p className="text-text-secondary p-5">По выбранным фильтрам пользователи не найдены.</p>
        )}

        <PaginationFooter list={users} />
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

const UsersFilters = ({ filters }: { filters: AdminUserFilters }) => {
  return (
    <AdminAutoFiltersForm shortcuts={[
      { field: "is_active", value: "true", label: "Активные" },
      { field: "is_blocked", value: "true", label: "Заблокированные" },
    ]} mobileFilters={filters} action={ROUTES.ADMIN_USERS} resetHref={ROUTES.ADMIN_USERS}>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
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

        <FilterSelect defaultValue={filters.is_active} label="Активность" name="is_active">
          <option value="">Все</option>
          <option value="true">Активные</option>
          <option value="false">Неактивные</option>
        </FilterSelect>

        <FilterSelect defaultValue={filters.is_blocked} label="Блокировка" name="is_blocked">
          <option value="">Все</option>
          <option value="true">Заблокированные</option>
          <option value="false">Не заблокированные</option>
        </FilterSelect>
      </div>
    </AdminAutoFiltersForm>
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

const UserRow = ({ user }: { user: AdminUserListItemResponse }) => {
  return (
    <tr className="border-border border-t align-top @max-5xl:grid @max-5xl:grid-cols-2 @max-5xl:items-start @max-5xl:gap-3 @max-5xl:p-3 @xl:grid-cols-4">
      <TableCell className="@max-5xl:col-span-2">
        <Link
          prefetch={false}
          className="hover:text-accent-primary block font-bold transition @max-5xl:py-1 @max-5xl:text-emerald-800 @5xl:max-w-[240px] @5xl:truncate"
          href={ROUTES.ADMIN_USER(user.id)}
        >
          {user.name}
        </Link>
        <p className="text-text-muted mt-1 text-xs">Номер: {user.id}</p>
      </TableCell>
      <TableCell label="Контакты" className="@max-5xl:col-span-2">
        <p className="text-text-primary font-bold">{formatPhoneMask(user.phone)}</p>
        <p className="text-text-muted mt-1 text-xs">{user.email ?? "-"}</p>
      </TableCell>
      <TableCell label="Активность">
        <StatusPill active={user.is_active} falseLabel="Неактивен" trueLabel="Активен" />
      </TableCell>
      <TableCell label="Блокировка">
        <StatusPill
          active={!user.is_blocked}
          falseLabel="Заблокирован"
          trueLabel="Не заблокирован"
        />
      </TableCell>
      <TableCell label="Заказы без отмен">{user.orders_count.toLocaleString("ru-RU")}</TableCell>
      <TableCell label="Оплачено за вычетом возвратов">{toPriceFormat(user.total_spent)}</TableCell>
      <TableCell label="Регистрация">{formatDate(user.created_at)}</TableCell>
      <TableCell className="@max-5xl:self-end @max-5xl:text-right @xl:col-end-5">
        <Link
          prefetch={false}
          aria-label={`Открыть покупателя ${user.name}`}
          className="border-border hover:bg-bg-hover inline-flex size-11 items-center justify-center rounded-lg border transition @5xl:size-9"
          href={ROUTES.ADMIN_USER(user.id)}
        >
          <Eye size={17} />
        </Link>
      </TableCell>
    </tr>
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
