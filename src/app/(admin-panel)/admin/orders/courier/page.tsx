import { loadAdminList, type ListPageProps } from "../../loadAdminList";
import AdminCourierView, { type ListResult } from "./AdminCourierView";

export default async function Page({ searchParams }: ListPageProps) {
  const initialData = await loadAdminList<ListResult>("/api/admin/orders/courier/queue", searchParams);
  return <AdminCourierView initialData={initialData} />;
}
