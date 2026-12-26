import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminAuthApi } from "@/entities/admin-auth";
import { ROUTES } from "@/shared/config";
import { AdminShell } from "@/widgets/admin-layout";
import { AdminApiError } from "@/shared/api";

interface AdminLayoutProps {
  children: React.ReactNode;
}

export { adminMetadata as metadata, adminViewport as viewport } from "@/shared/config/adminApp";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: AdminLayoutProps) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("admin_access_token")?.value;

  if (!accessToken) {
    redirect(ROUTES.ADMIN_LOGIN);
  }

  try {
    const currentUser = await adminAuthApi.getMe(accessToken);
    const canReadRoles = currentUser.role === "admin" || currentUser.permissions.some(permission => ["*", "admin:roles:read", "admin:staff:read"].includes(permission));
    const rolesResponse = canReadRoles
      ? await adminAuthApi.getRoles(accessToken).catch(() => ({ items: [] }))
      : { items: [] };

    return (
      <AdminShell currentUser={currentUser} roles={rolesResponse.items}>
        {children}
      </AdminShell>
    );
  } catch (error: unknown) {
    if (error instanceof AdminApiError && [401, 403].includes(error.status)) redirect(`${ROUTES.ADMIN_LOGIN}?reason=session_expired`);
    return <section role="alert" className="rounded-xl border p-6">Не удалось проверить доступ к админке. Обновите страницу.</section>;
  }
}
