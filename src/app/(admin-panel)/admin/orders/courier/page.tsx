import { loadAdminList, notificationTarget, type ListPageProps } from "../../loadAdminList";
import AdminCourierView, { type ListResult } from "./AdminCourierView";

export default async function Page({ searchParams }: ListPageProps) {
  const orderId = notificationTarget((await searchParams).order);
  const initialData = await loadAdminList<ListResult>("/api/admin/orders/courier/queue", searchParams, params => ({
    order_id: orderId?.toString(),
    q: orderId ? undefined : params.get("q")?.trim().slice(0, 100) || undefined,
  }));
  return <AdminCourierView key={orderId} orderId={orderId} initialData={initialData} />;
}
