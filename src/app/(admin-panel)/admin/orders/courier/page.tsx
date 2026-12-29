import { loadAdminList, notificationTarget, type ListPageProps } from "../../loadAdminList";
import AdminCourierView, { type ListResult } from "./AdminCourierView";

export default async function Page({ searchParams }: ListPageProps) {
  const orderId = notificationTarget((await searchParams).order);
  const initialData = await loadAdminList<ListResult>("/api/admin/orders/courier/queue", searchParams, () => ({ order_id: orderId?.toString() }));
  return <AdminCourierView key={orderId} orderId={orderId} initialData={initialData} />;
}
