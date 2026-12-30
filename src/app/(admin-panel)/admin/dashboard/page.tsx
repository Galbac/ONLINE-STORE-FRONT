import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminOrderApi } from "@/entities/admin-order";
import { adminDashboardApi } from "@/entities/admin-dashboard";
import { adminAuthApi } from "@/entities/admin-auth";
import { ROUTES } from "@/shared/config";
import { adminNavigationItems, canAccessAdminItem } from "@/widgets/admin-layout";
import { AdminDashboardView } from "@/widgets/admin-dashboard";

export const dynamic = "force-dynamic";

const DASHBOARD_SALES_DAYS = 14;

export default async function Page() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("admin_access_token")?.value;

  if (!accessToken) {
    redirect(ROUTES.ADMIN_LOGIN);
  }

  const dateRange = getSalesDateRange(DASHBOARD_SALES_DAYS);

  const currentUser = await adminAuthApi.getMe(accessToken).catch(() => null);
  if (!currentUser) {
    return <p role="alert">Не удалось загрузить профиль. Обновите страницу.</p>;
  }
  const landing = adminNavigationItems.find(item =>
    !item.hiddenInMenu && canAccessAdminItem(item, currentUser, currentUser.permissions),
  );
  if (!landing) return null;
  if (landing.href !== ROUTES.ADMIN_DASHBOARD) redirect(landing.href);

  try {
    const can = (permission: string) => currentUser.role === "admin" || currentUser.permissions.includes("*") || currentUser.permissions.includes(permission);
    const canReadSales = can("admin:dashboard:sales:read");
    const canReadOrders = can("admin:orders:read");
    const queue = canReadOrders ? null : can("admin:orders:pick") ? "assembly" : can("admin:orders:deliver") ? "courier" : null;
    const [dashboard, sales, lowStock, analytics, queuePreview] = await Promise.all([
      adminDashboardApi.getSummary(accessToken),
      canReadSales ? adminDashboardApi.getSales(
        {
          date_from: dateRange.dateFrom,
          date_to: dateRange.dateTo,
          group_by: "day",
        },
        accessToken,
      ) : Promise.resolve(null),
      can("admin:products:read") ? adminDashboardApi.getLowStock(
        {
          limit: 6,
          offset: 0,
        },
        accessToken,
      ) : Promise.resolve(null),
      canReadSales ? adminDashboardApi.getAnalytics({ period: "week" }, accessToken).catch(() => null) : Promise.resolve(null),
      queue ? adminOrderApi.getQueuePreview(queue, accessToken).catch(() => null) : null,
    ]);

    return <AdminDashboardView
      queuePreview={queuePreview}
      canCreateProduct={can("admin:products:create")}
      canReadCategories={can("admin:categories:read")}
      canUpload={can("admin:uploads:create")}
      canReadUsers={can("admin:users:read")}
      canPick={can("admin:orders:pick")}
      canDeliver={can("admin:orders:deliver")}
      dashboard={dashboard} lowStock={lowStock} sales={sales} analytics={analytics} canReadOrders={canReadOrders} canReadSales={canReadSales} />;
  } catch {
    return (
      <section className="border-border bg-bg-primary rounded-lg border p-5 shadow-soft sm:p-6">
        <h1 className="text-2xl font-bold text-text-primary">Моя смена</h1>
        <p className="text-text-secondary mt-3 leading-7">
          Не удалось загрузить данные смены. Обновите страницу или войдите заново.
        </p>
      </section>
    );
  }
}

const getSalesDateRange = (days: number): { dateFrom: string; dateTo: string } => {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());
  const dateTo = new Date(`${today}T12:00:00`);
  const dateFrom = new Date(dateTo);
  dateFrom.setDate(dateTo.getDate() - (days - 1));

  return {
    dateFrom: toIsoDate(dateFrom),
    dateTo: toIsoDate(dateTo),
  };
};

const toIsoDate = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
};
