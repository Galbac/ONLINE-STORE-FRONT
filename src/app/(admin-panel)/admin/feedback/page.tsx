import { cookies } from "next/headers";
import { adminAuthApi } from "@/entities/admin-auth";
import { notificationTarget, type ListPageProps } from "../loadAdminList";
import AdminFeedbackView from "./AdminFeedbackView";

export default async function Page({ searchParams }: ListPageProps) {
  const ticket = notificationTarget((await searchParams).ticket);
  const token = (await cookies()).get("admin_access_token")?.value;
  const user = token ? await adminAuthApi.getMe(token).catch(() => null) : null;
  const canReadOrders = user?.role === "admin" || !!user?.permissions.some(p => p === "*" || p === "admin:orders:read");
  return <AdminFeedbackView key={ticket} ticket={ticket} canReadOrders={canReadOrders} />;
}
