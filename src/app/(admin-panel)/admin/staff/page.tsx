import { toPageSize } from "@/shared/lib/pagination";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { loadStaffStores } from "@/features/staff-store";
import { adminAuthApi } from "@/entities/admin-auth";
import { adminStaffApi, type AdminStaffListParams } from "@/entities/admin-staff";
import { ROUTES } from "@/shared/config";
import { AdminStaffView, type AdminStaffFilters } from "@/widgets/admin-staff";

interface AdminStaffPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: AdminStaffPageProps) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("admin_access_token")?.value;

  if (!accessToken) {
    redirect(ROUTES.ADMIN_LOGIN);
  }

  const filters = getFilters(await searchParams);

  try {
    const [staff, rolesResponse, user, points] = await Promise.all([
      adminStaffApi.getList(getStaffListParams(filters), accessToken),
      adminStaffApi.getRoles(accessToken),
      adminAuthApi.getMe(accessToken),
      loadStaffStores(),
    ]);

    const canDelete = user.role === "admin" || user.permissions.includes("admin:staff:delete");
    return <AdminStaffView stores={points} actorStore={user.assigned_pickup_point_id ?? null} canDelete={canDelete} currentUserId={user.id} filters={filters} roles={rolesResponse.items.map(({ code, name }) => ({ code, name }))} staff={staff} />;
  } catch {
    return (
      <section className="border-border bg-bg-primary shadow-soft rounded-lg border p-5 sm:p-6">
        <h1 className="text-text-primary text-2xl font-bold">Сотрудники</h1>
        <p className="text-text-secondary mt-3 leading-7">
          Не удалось загрузить список сотрудников. Обновите страницу или войдите заново.
        </p>
      </section>
    );
  }
}

const getFilters = (
  searchParams: Record<string, string | string[] | undefined>,
): AdminStaffFilters => {
  return {
    is_active: getSearchParam(searchParams.is_active),
    assigned_pickup_point_id: getSearchParam(searchParams.assigned_pickup_point_id),
    limit: String(toPageSize(searchParams.limit)),
    page: getPageParam(searchParams.page),
    q: getSearchParam(searchParams.q),
    role: getSearchParam(searchParams.role),
  };
};

const getStaffListParams = (filters: AdminStaffFilters): AdminStaffListParams => {
  const params: AdminStaffListParams = {
    limit: filters.limit,
    page: filters.page,
  };

  if (/^[1-9][0-9]{0,17}$/.test(filters.assigned_pickup_point_id)) {
    params.assigned_pickup_point_id = filters.assigned_pickup_point_id;
  }

  if (filters.is_active) {
    params.is_active = filters.is_active;
  }

  if (filters.q) {
    params.q = filters.q;
  }

  if (filters.role) {
    params.role = filters.role;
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
