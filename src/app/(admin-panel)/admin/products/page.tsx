import { toPageSize } from "@/shared/lib/pagination";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminCategoryApi } from "@/entities/admin-category";
import { adminDashboardApi } from "@/entities/admin-dashboard";
import { adminProductApi, productViewPeriods } from "@/entities/admin-product";
import { adminAuthApi } from "@/entities/admin-auth";
import type { AdminProductListParams } from "@/entities/admin-product";
import { ROUTES } from "@/shared/config";
import { AdminProductsView, type AdminProductFilters } from "@/widgets/admin-products";

interface AdminProductsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: AdminProductsPageProps) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("admin_access_token")?.value;

  if (!accessToken) {
    redirect(ROUTES.ADMIN_LOGIN);
  }

  const filters = getFilters(await searchParams);
  const selectedCategoryId = Number(filters.category_id);
  const lowStockParams =
    filters.category_id && Number.isInteger(selectedCategoryId) && selectedCategoryId > 0
      ? {
          category_id: selectedCategoryId,
          limit: 6,
          offset: 0,
        }
      : {
          limit: 6,
          offset: 0,
        };

  try {
    const [products, categories, lowStock, currentUser] = await Promise.all([
      adminProductApi.getList(getProductListParams(filters), accessToken),
      adminCategoryApi.getAll(accessToken),
      adminDashboardApi.getLowStock(lowStockParams, accessToken),
      adminAuthApi.getMe(accessToken),
    ]);

    return (
      <AdminProductsView
        canDelete={currentUser.role === "admin" || currentUser.permissions.includes("admin:products:delete")}
        canCreate={currentUser.role === "admin" || currentUser.permissions.includes("admin:products:create")}
        categories={categories}
        filters={filters}
        lowStock={lowStock}
        products={products}
      />
    );
  } catch {
    return (
      <section className="border-border bg-bg-primary shadow-soft rounded-lg border p-5 sm:p-6">
        <h1 className="text-text-primary text-2xl font-bold">Товары</h1>
        <p className="text-text-secondary mt-3 leading-7">
          Не удалось загрузить список товаров. Обновите страницу или войдите заново.
        </p>
      </section>
    );
  }
}

const getFilters = (
  searchParams: Record<string, string | string[] | undefined>,
): AdminProductFilters => {
  const period = productViewPeriods.find(([key]) => key === getSearchParam(searchParams.views_period))?.[0];
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());
  const viewDate = (value: string) => {
    if (period !== "custom" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return "";
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? value : "";
  };
  const from = viewDate(getSearchParam(searchParams.views_from)) || (period === "custom" ? today : "");
  const to = viewDate(getSearchParam(searchParams.views_to));
  const hasViews = getSearchParam(searchParams.has_views);
  const hasImage = getSearchParam(searchParams.has_image);
  const sort = getSearchParam(searchParams.sort);
  return {
    views_period: period && period !== "all" ? period : "",
    views_from: from,
    views_to: to >= from ? to : "",
    has_views: hasViews === "true" || hasViews === "false" ? hasViews : "",
    has_image: hasImage === "true" || hasImage === "false" ? hasImage : "",
    sort: ["views_desc", "views_asc", "name_asc", "stock_asc", "price_asc"].includes(sort) ? sort : "",
    category_id: getSearchParam(searchParams.category_id),
    in_stock: getSearchParam(searchParams.in_stock),
    low_stock: getSearchParam(searchParams.low_stock),
    is_active: getSearchParam(searchParams.is_active),
    is_available: getSearchParam(searchParams.is_available),
    limit: String(toPageSize(searchParams.limit)),
    page: getPageParam(searchParams.page),
    q: getSearchParam(searchParams.q),
    sync_status: getSearchParam(searchParams.sync_status),
  };
};

const getProductListParams = (filters: AdminProductFilters): AdminProductListParams => {
  const params: AdminProductListParams = {
    views_period: filters.views_period || "all",
    limit: filters.limit,
    page: filters.page,
  };

  if (filters.views_from) params.views_from = filters.views_from;
  if (filters.views_to) params.views_to = filters.views_to;
  if (filters.has_views) params.has_views = filters.has_views;
  if (filters.has_image) params.has_image = filters.has_image;
  if (filters.sort) params.sort = filters.sort;

  if (filters.category_id) {
    params.category_id = filters.category_id;
  }

  if (filters.low_stock) params.low_stock = filters.low_stock;
  if (filters.in_stock) {
    params.in_stock = filters.in_stock;
  }

  if (filters.is_available) {
    params.is_available = filters.is_available;
  }

  if (filters.is_active) {
    params.is_active = filters.is_active;
  }

  if (filters.q) {
    params.q = filters.q;
  }

  if (filters.sync_status) {
    params.sync_status = filters.sync_status;
  }

  return params;
};

const getSearchParam = (value: string | string[] | undefined): string => {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }

  return value ?? "";
};

const getPageParam = (value: string | string[] | undefined): string => {
  const page = Number(getSearchParam(value));

  if (!Number.isInteger(page) || page < 1) {
    return "1";
  }

  return String(page);
};
