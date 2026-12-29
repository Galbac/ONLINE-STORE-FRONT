import { loadAdminList, notificationTarget, type ListPageProps } from "../../loadAdminList";
import AdminAssemblyView, { type ListResult } from "./AdminAssemblyView";

export default async function Page({ searchParams }: ListPageProps) {
  const orderId = notificationTarget((await searchParams).order);
  const initialData = await loadAdminList<ListResult>("/api/admin/orders/assembly", searchParams, () => ({ order_id: orderId?.toString() }));
  return <AdminAssemblyView key={orderId} orderId={orderId} initialData={initialData} />;
}
