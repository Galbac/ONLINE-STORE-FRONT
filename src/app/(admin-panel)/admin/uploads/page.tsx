import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROUTES } from "@/shared/config";
import { AdminUploadsView } from "@/widgets/admin-uploads";
import { adminAuthApi } from "@/entities/admin-auth";

export const dynamic = "force-dynamic";

export default async function Page() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("admin_access_token")?.value;

  if (!accessToken) {
    redirect(ROUTES.ADMIN_LOGIN);
  }

  const currentUser = await adminAuthApi.getMe(accessToken);
  const canDelete = currentUser.role === "admin" || currentUser.permissions.includes("admin:uploads:delete");
  return <AdminUploadsView canDelete={canDelete} />;
}
