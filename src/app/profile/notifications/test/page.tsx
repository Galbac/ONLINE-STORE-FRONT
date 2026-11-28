import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { adminAuthApi, type AdminMeResponse } from "@/entities/admin-auth";
import { AdminApiError } from "@/shared/api";
import { ProfileNotificationTestPage } from "@/widgets/profile-notification-test";

export const dynamic = "force-dynamic";

export default async function NotificationTestRoute() {
  const cookieStore = await cookies();
  const adminAccessToken = cookieStore.get("admin_access_token")?.value;
  const isDevelopment = process.env.NODE_ENV === "development";

  if (!isDevelopment) {
    if (!adminAccessToken) notFound();

    let currentUser: AdminMeResponse;
    try {
      currentUser = await adminAuthApi.getMe(adminAccessToken);
    } catch (error: unknown) {
      if (error instanceof AdminApiError && [401, 403].includes(error.status)) notFound();
      return <section role="alert" className="rounded-xl border p-6">Не удалось проверить доступ к тестированию уведомлений. Обновите страницу.</section>;
    }

    if (!currentUser.is_active || !["admin", "manager"].includes(currentUser.role)) notFound();
  }

  return <ProfileNotificationTestPage />;
}
