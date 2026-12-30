import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminStaffApi } from "@/entities/admin-staff";
import { loadStaffStores } from "@/features/staff-store";
import { adminAuthApi } from "@/entities/admin-auth";
import { ROUTES } from "@/shared/config";
import { AdminStaffCreateView } from "@/widgets/admin-staff-create";

export const dynamic = "force-dynamic";

export default async function Page() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("admin_access_token")?.value;

  if (!accessToken) {
    redirect(ROUTES.ADMIN_LOGIN);
  }

  try {
    const [rolesResponse, currentUser, points] = await Promise.all([
      adminStaffApi.getRoles(accessToken),
      adminAuthApi.getMe(accessToken),
      loadStaffStores(),
    ]);
    const roles = rolesResponse.items.filter(role => currentUser.role === "admin" || role.code !== "admin");

    return <AdminStaffCreateView stores={points} actorStore={currentUser.assigned_pickup_point_id ?? null} roles={roles} />;
  } catch {
    return (
      <section className="border-border bg-bg-primary shadow-soft rounded-lg border p-5 sm:p-6">
        <h1 className="text-text-primary text-2xl font-bold">Создание сотрудника</h1>
        <p className="text-text-secondary mt-3 leading-7">
          Не удалось загрузить роли. Обновите страницу или войдите заново.
        </p>
      </section>
    );
  }
}
