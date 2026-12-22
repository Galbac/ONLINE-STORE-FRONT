import { loadAdminList, type ListPageProps } from "../../loadAdminList";
import AdminAssemblyView, { type ListResult } from "./AdminAssemblyView";

export default async function Page({ searchParams }: ListPageProps) {
  const initialData = await loadAdminList<ListResult>("/api/admin/orders/assembly", searchParams);
  return <AdminAssemblyView initialData={initialData} />;
}
