"use client";

import { ViewPeriodFilter } from "./ViewPeriodFilter";
import { AdminProductViews } from "@/features/admin-product-views";
import { AdminDeleteRowButton } from "@/features/admin-delete-row";
import { PaginationFooter } from "@/shared/ui/pagination";
import { Thumbnail } from "@/shared/ui/thumbnail/Thumbnail";
import { AdminAutoFiltersForm, AdminTableCell as TableCell } from "@/shared/ui";
import Link from "next/link";
import { ChevronRight, Download, Edit, ImageOff, PackagePlus, Search } from "lucide-react";
import type { AdminCategoryListItemResponse } from "@/entities/admin-category";
import type { AdminLowStockResponse } from "@/entities/admin-dashboard";
import type { AdminProductListItemResponse, AdminProductListResponse, ProductViewPeriod } from "@/entities/admin-product";
import { ROUTES } from "@/shared/config";
import { formatProductType } from "@/shared/lib/format";
import { toPriceFormat, formatSyncStatus } from "@/shared/lib/format";

export interface AdminProductFilters {
  views_period: ProductViewPeriod | "";
  views_from: string;
  views_to: string;
  has_views: string;
  has_image: string;
  sort: string;
  category_id: string;
  in_stock: string;
  is_active: string;
  is_available: string;
  limit: string;
  page: string;
  q: string;
  sync_status: string;
}

interface AdminProductsViewProps {
  canCreate: boolean;
  canDelete: boolean;
  categories: AdminCategoryListItemResponse[];
  filters: AdminProductFilters;
  lowStock: AdminLowStockResponse;
  products: AdminProductListResponse;
}

export const AdminProductsView = ({
  canCreate,
  canDelete,
  categories,
  filters,
  lowStock,
  products,
}: AdminProductsViewProps) => {
  return (
    <div className="space-y-3 md:space-y-6">
      <section className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-text-primary sm:text-3xl">Товары <small className="shift-count md:hidden">{products.total}</small></h1>
          <p className="text-text-secondary mt-2 hidden md:block">
            Каталог, остатки, доступность и статусы синхронизации.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <a aria-label="Экспорт остатков в CSV"
            href="/api/admin/products/export"
            target="_blank"
            download
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 shadow-xs hover:bg-slate-50 transition active:scale-95"
          >
            <Download size={15} /><span className="hidden md:inline">Экспорт остатков (CSV)</span>
          </a>
          {canCreate ? <Link
            prefetch={false}
            className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition"
            aria-label="Создать товар" href={ROUTES.ADMIN_PRODUCT_CREATE}
          >
            <PackagePlus size={18} />
            <span className="hidden md:inline">Создать товар</span>
          </Link> : null}
        </div>
      </section>

      <section className="hidden grid-cols-3 gap-2 md:grid md:gap-4">
        <SummaryCard label="Всего найдено" value={products.total.toLocaleString("ru-RU")} />
        <SummaryCard
          label={filters.category_id ? "Низкий остаток в категории" : "Низкий остаток по каталогу"}
          value={lowStock.total.toLocaleString("ru-RU")}
        />
        <SummaryCard label="Всего категорий" value={categories.length.toLocaleString("ru-RU")} />
      </section>

      <ProductsFilters categories={categories} filters={filters} />

      {lowStock.total > 0 && <a href="#replenish" className="flex min-h-11 items-center justify-between rounded-2xl bg-white px-4 text-sm font-semibold md:hidden">
        Мало на складе · {lowStock.total}<ChevronRight size={17} />
      </a>}
      <section className="border-border bg-bg-primary overflow-hidden rounded-lg border shadow-soft">
        <div className="border-border hidden flex-wrap items-center justify-between gap-3 border-b p-4 md:flex">
          <div>
            <h2 className="font-bold text-text-primary">Список товаров</h2>
            <p className="text-text-secondary mt-1 text-sm">
              Страница {products.page} из {products.pages || 1}
            </p>
          </div>
          <span className="text-text-secondary text-sm font-bold">
            {products.items.length} из {products.total}
          </span>
        </div>

        {products.items.length > 0 ? (
          <>
          <ul className="divide-y divide-border md:hidden">
            {products.items.map(product => (
              <li key={product.id} className="relative px-3 py-2">
                <Link href={ROUTES.ADMIN_PRODUCT_EDIT(product.id)} prefetch={false} className="flex items-center gap-3 py-1">
                  <ProductPhoto src={product.preview_image_url} />
                  <div className="min-w-0 flex-1">
                    <strong className="block text-[15px] leading-5 [overflow-wrap:anywhere]">{product.name}</strong>
                    <div className="mt-1 flex flex-wrap gap-x-3 text-sm">
                      <b>{toPriceFormat(product.price)}</b>
                      <span className={Number(product.stock_quantity) <= Number(product.low_stock_threshold) ? "text-error" : "text-text-secondary"}>
                        Остаток {formatQuantity(product.stock_quantity)} {product.unit}
                      </span>
                    </div>
                    {(!product.is_active || !product.is_available) && <span className="text-xs text-error">{!product.is_active ? "Скрыт" : "Недоступен"}</span>}
                  </div>
                  <ChevronRight className="shrink-0 text-text-muted" size={18} />
                </Link>
                <details className="ml-15 text-xs text-text-secondary">
                  <summary className="flex min-h-9 cursor-pointer items-center gap-1 font-medium text-accent-primary">
                    {product.sku ? product.sku + " · " : ""}Действия
                  </summary>
                  <div className="space-y-2 pb-2 [overflow-wrap:anywhere]">
                    <p>{product.category?.name} · {product.barcode || "Без штрихкода"}</p>
                    <p>Порог {formatQuantity(product.low_stock_threshold)} {product.unit} · 1С {formatSyncStatus(product.sync_status)}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {product.total_views != null && <AdminProductViews product={product} totalViews={product.total_views}
                        initialQuery={{ period: filters.views_period || "all", ...(filters.views_from && { date_from: filters.views_from }), ...(filters.views_to && { date_to: filters.views_to }) }} />}
                      {canDelete && <AdminDeleteRowButton entity="product" id={product.id} name={product.name} lastOnPage={products.items.length === 1 && products.page > 1} />}
                    </div>
                  </div>
                </details>
              </li>
            ))}
          </ul>
          <div className="@container hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left @max-5xl:block">
              <thead className="@max-5xl:sr-only bg-bg-secondary text-text-muted text-xs uppercase">
                <tr>
                  <TableHeader>Товар</TableHeader>
                  <TableHeader>Категория</TableHeader>
                  <TableHeader>Цена</TableHeader>
                  <TableHeader>Остаток</TableHeader>
                  <TableHeader>Активность</TableHeader>
                  <TableHeader>Наличие</TableHeader>
                  <TableHeader>Синхронизация 1С</TableHeader>
                  <TableHeader>Всего просмотров</TableHeader>
                  <TableHeader><span className="sr-only">Действия</span></TableHeader>
                </tr>
              </thead>
              <tbody className="@max-5xl:block">
                {products.items.map((product) => (
                  <ProductRow key={product.id} product={product} filters={filters} canDelete={canDelete}
                    lastOnPage={products.items.length === 1 && products.page > 1} />
                ))}
              </tbody>
            </table>
          </div>
          </>
        ) : (
          <p className="text-text-secondary p-5">По выбранным фильтрам товары не найдены.</p>
        )}

        <PaginationFooter list={products} />
      </section>

      {lowStock.items.length > 0 ? (
        <section id="replenish" className="border-border bg-bg-primary rounded-lg border p-5 shadow-soft">
          <h2 className="text-xl font-bold text-text-primary">Требуют пополнения</h2>
          <p className="mt-1 text-sm text-text-secondary">
            {filters.category_id ? "По выбранной категории" : "По всему каталогу"}, без учёта поиска и других фильтров.
            {" "}Показано {lowStock.items.length} из {lowStock.total}.
          </p>
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {lowStock.items.map((product) => (
              <Link
                key={product.id}
                href={ROUTES.ADMIN_PRODUCT_EDIT(product.id)}
                prefetch={false}
                className="group border-border hover:border-accent-primary focus-visible:outline-accent-primary flex min-w-0 items-center gap-3 rounded-lg border p-3 transition-colors hover:bg-emerald-50/50 focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                <ProductPhoto src={product.preview_image_url} />
                <div className="min-w-0 flex-1">
                  <p className="text-text-primary group-hover:text-accent-primary line-clamp-2 font-bold [overflow-wrap:anywhere]">
                    {product.name}
                  </p>
                  <p className="text-text-muted mt-1 truncate text-xs">
                    {product.sku ? `Арт: ${product.sku}` : formatProductType(product.product_type)}
                  </p>
                  <p className="text-error mt-1 text-sm font-bold">
                    {formatQuantity(product.stock_quantity)} {product.unit}
                    <span className="text-text-muted font-normal">
                      {" "} / порог {formatQuantity(product.low_stock_threshold)} {product.unit}
                    </span>
                  </p>
                </div>
                <ChevronRight className="text-text-muted group-hover:text-accent-primary shrink-0" size={18} aria-hidden />
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
};

const SummaryCard = ({ label, value }: { label: string; value: string }) => {
  return (
    <article className="border-border bg-bg-primary shadow-soft flex min-w-0 flex-col justify-between rounded-lg border p-2 md:p-5">
      <p className="text-text-secondary text-xs [overflow-wrap:anywhere] md:text-sm">{label}</p>
      <p className="text-text-primary mt-1 text-lg font-bold [overflow-wrap:anywhere] md:mt-2 md:text-2xl">{value}</p>
    </article>
  );
};

const ProductsFilters = ({
  categories,
  filters,
}: {
  categories: AdminCategoryListItemResponse[];
  filters: AdminProductFilters;
}) => {
  return (
    <AdminAutoFiltersForm shortcuts={[
      { field: "in_stock", value: "false", label: "Закончились" },
      { field: "has_image", value: "false", label: "Без фото" },
      { field: "is_active", value: "false", label: "Скрытые" },
    ]} mobileFilters={filters} action={ROUTES.ADMIN_PRODUCTS} resetHref={ROUTES.ADMIN_PRODUCTS}>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-7">
        <label className="xl:col-span-2">
          <span className="mb-2 block text-sm font-bold">Поиск</span>
          <span className="border-border focus-within:border-accent-primary flex h-11 items-center gap-2 rounded-lg border px-3 transition">
            <Search className="text-text-muted shrink-0" size={18} />
            <input
              className="placeholder:text-text-muted min-w-0 flex-1 bg-transparent text-sm outline-none"
              defaultValue={filters.q}
              name="q"
              placeholder="Название, артикул, штрихкод"
              type="search"
            />
          </span>
        </label>

        <FilterSelect defaultValue={filters.category_id} label="Категория" name="category_id">
          <option value="">Все</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </FilterSelect>

        <FilterSelect defaultValue={filters.is_active} label="Активность" name="is_active">
          <option value="">Все</option>
          <option value="true">Активные</option>
          <option value="false">Неактивные</option>
        </FilterSelect>

        <FilterSelect defaultValue={filters.is_available} label="Доступность" name="is_available">
          <option value="">Все</option>
          <option value="true">Доступные</option>
          <option value="false">Недоступные</option>
        </FilterSelect>

        <FilterSelect defaultValue={filters.in_stock} label="Остаток" name="in_stock">
          <option value="">Все</option>
          <option value="true">Есть остаток</option>
          <option value="false">Нет остатка</option>
        </FilterSelect>

        <FilterSelect defaultValue={filters.sync_status} label="Синхронизация 1С" name="sync_status">
          <option value="">Все</option>
          <option value="synced">Синхронизирован</option>
          <option value="pending">В очереди</option>
          <option value="error">Ошибка</option>
        </FilterSelect>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-5">
        <ViewPeriodFilter period={filters.views_period} from={filters.views_from} to={filters.views_to} />
        <FilterSelect defaultValue={filters.has_views} label="Просмотры" name="has_views">
          <option value="">Все товары</option>
          <option value="true">С просмотрами</option>
          <option value="false">Без просмотров</option>
        </FilterSelect>
        <FilterSelect defaultValue={filters.has_image} label="Фото" name="has_image">
          <option value="">Все товары</option>
          <option value="true">С фото</option>
          <option value="false">Без фото</option>
        </FilterSelect>
        <FilterSelect defaultValue={filters.sort} label="Сортировка" name="sort">
          <option value="">Сначала новые</option>
          <option value="views_desc">Сначала больше просмотров</option>
          <option value="views_asc">Сначала меньше просмотров</option>
        </FilterSelect>
      </div>
    </AdminAutoFiltersForm>
  );
};

interface FilterSelectProps {
  children: React.ReactNode;
  defaultValue: string;
  label: string;
  name: string;
}

const FilterSelect = ({ children, defaultValue, label, name }: FilterSelectProps) => {
  return (
    <label>
      <span className="mb-2 block text-sm font-bold">{label}</span>
      <select
        className="border-border focus:border-accent-primary h-11 w-full rounded-lg border bg-bg-primary px-3 text-sm outline-none transition"
        defaultValue={defaultValue}
        name={name}
      >
        {children}
      </select>
    </label>
  );
};

const ProductPhoto = ({ src }: { src: string | null | undefined }) => (
  <span className="border-border bg-bg-primary grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg border p-1">
    <Thumbnail src={src} size={48} fit="contain">
      <ImageOff className="text-text-muted" size={18} role="img" aria-label="Нет фото" />
    </Thumbnail>
  </span>
);

const ProductRow = ({ product, filters, canDelete, lastOnPage }: {
  filters: AdminProductFilters;
  product: AdminProductListItemResponse;
  canDelete: boolean;
  lastOnPage: boolean;
}) => {
  const isLowStock = Number(product.stock_quantity) <= Number(product.low_stock_threshold);

  return (
    <tr className="relative hover:bg-slate-50 border-border border-t align-top @max-5xl:grid @max-5xl:grid-cols-2 @max-5xl:items-start @max-5xl:gap-3 @max-5xl:p-3 @xl:grid-cols-4">
      <TableCell className="@max-5xl:col-span-2">
        <div className="flex items-center gap-3">
          <ProductPhoto src={product.preview_image_url} />
          <div className="min-w-0">
            <Link
              prefetch={false}
              className="after:absolute after:inset-0 hover:text-accent-primary block font-bold transition @max-5xl:py-1 @max-5xl:text-emerald-800 @5xl:max-w-[280px]"
              href={ROUTES.ADMIN_PRODUCT_EDIT(product.id)}
            >
              {product.name}
            </Link>
            <p className="text-text-muted mt-1 text-xs">
              Артикул: {product.sku ?? "-"} · Штрихкод: {product.barcode ?? "-"}
            </p>
          </div>
        </div>
      </TableCell>
      <TableCell label="Категория" className="@max-5xl:col-span-2">{product.category?.name ?? "-"}</TableCell>
      <TableCell label="Цена" className="@max-5xl:font-bold">{toPriceFormat(product.price)}</TableCell>
      <TableCell label="Остаток">
        <span className={isLowStock ? "font-bold text-error" : "text-text-primary"}>
          {formatQuantity(product.stock_quantity)} {product.unit}
        </span>
        <p className="text-text-muted mt-1 text-xs">порог {formatQuantity(product.low_stock_threshold)}</p>
      </TableCell>
      <TableCell label="Активность">
        <StatusPill active={product.is_active} falseLabel="Неактивен" trueLabel="Активен" />
      </TableCell>
      <TableCell label="Наличие">
        <StatusPill active={product.is_available} falseLabel="Недоступен" trueLabel="Доступен" />
      </TableCell>
      <TableCell label="Синхронизация 1С">{formatSyncStatus(product.sync_status)}</TableCell>
      <TableCell label="Всего просмотров">
        {product.total_views == null ? "—" : (
          <AdminProductViews
            product={product}
            totalViews={product.total_views}
            initialQuery={{
              period: filters.views_period || "all",
              ...(filters.views_from && { date_from: filters.views_from }),
              ...(filters.views_to && { date_to: filters.views_to }),
            }}
          />
        )}
      </TableCell>
      <TableCell className="@max-5xl:self-end @max-5xl:text-right @xl:col-end-5">
        <div className="relative z-10 inline-flex items-center gap-2">
          <Link
            prefetch={false}
            className="relative z-10 border-border hover:bg-bg-hover inline-flex size-11 items-center justify-center rounded-lg border transition @5xl:size-9"
            href={ROUTES.ADMIN_PRODUCT_EDIT(product.id)}
            aria-label={`Редактировать ${product.name}`}
          >
            <Edit size={17} />
          </Link>
          {canDelete && <AdminDeleteRowButton entity="product" id={product.id} name={product.name} lastOnPage={lastOnPage} />}
        </div>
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
          ? "inline-flex rounded-lg bg-green-50 px-2.5 py-1 text-xs font-bold text-success"
          : "inline-flex rounded-lg bg-red-50 px-2.5 py-1 text-xs font-bold text-error"
      }
    >
      {active ? trueLabel : falseLabel}
    </span>
  );
};

const TableHeader = ({ children }: { children?: React.ReactNode }) => {
  return <th className="px-4 py-3 font-bold">{children}</th>;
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
