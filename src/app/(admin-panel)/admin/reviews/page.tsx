import { loadAdminList, type ListPageProps } from "../loadAdminList";
import AdminReviewsView, { type ListResult } from "./AdminReviewsView";

export default async function Page({ searchParams }: ListPageProps) {
  const initialData = await loadAdminList<ListResult>("/api/admin/reviews", searchParams, (params) => {
    const status = params.get("status");
    return { q: params.get("q")?.trim().slice(0, 255) || undefined, is_approved: status === "approved" ? true : status === "pending" ? false : undefined };
  });
  return <AdminReviewsView initialData={initialData} />;
}
