import { loadAdminList, type ListPageProps } from "../loadAdminList";
import AdminBannersView, { type BannerList } from "./AdminBannersView";

function booleanParam(value: string | null) {
  return value === "true" || value === "false" ? value : undefined;
}

export default async function Page({ searchParams }: ListPageProps) {
  const initialData = await loadAdminList<BannerList>("/api/admin/banners", searchParams, (params) => ({
    q: params.get("q")?.slice(0, 255).trim() || undefined,
    is_active: booleanParam(params.get("is_active")),
    has_image: booleanParam(params.get("has_image")),
  }));
  return <AdminBannersView initialData={initialData} />;
}
