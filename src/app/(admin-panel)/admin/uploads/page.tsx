import { loadAdminList, type ListPageProps } from "../loadAdminList";
import { API_ENDPOINTS } from "@/shared/api";
import type { AdminUploadListResponse } from "@/entities/admin-upload";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROUTES } from "@/shared/config";
import { AdminUploadsView } from "@/widgets/admin-uploads";
import { adminAuthApi } from "@/entities/admin-auth";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: ListPageProps) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("admin_access_token")?.value;

  if (!accessToken) {
    redirect(ROUTES.ADMIN_LOGIN);
  }

  const [currentUser, initialData] = await Promise.all([
    adminAuthApi.getMe(accessToken),
    loadAdminList<AdminUploadListResponse>(API_ENDPOINTS.ADMIN.UPLOADS, searchParams, (params) => ({
      entity_type: params.get("entity_type") || undefined,
      kind: ["image", "video"].includes(params.get("kind") ?? "") ? params.get("kind") ?? undefined : undefined,
      q: params.get("q")?.slice(0, 255).trim() || undefined,
    })),
  ]);
  const canDelete = currentUser.role === "admin" || currentUser.permissions.includes("admin:uploads:delete");
  return <AdminUploadsView canDelete={canDelete} initialData={initialData} />;
}
