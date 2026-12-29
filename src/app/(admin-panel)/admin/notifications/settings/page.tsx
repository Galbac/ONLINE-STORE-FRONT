import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminAuthApi } from "@/entities/admin-auth";
import { adminNotificationApi } from "@/entities/admin-notification";
import { ROUTES } from "@/shared/config";
import { AdminNotificationSettingsView } from "@/widgets/admin-notification-settings";

export const dynamic = "force-dynamic";

export default async function Page() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("admin_access_token")?.value;

  if (!accessToken) {
    redirect(ROUTES.ADMIN_LOGIN);
  }

  try {
    const [settings, currentUser] = await Promise.all([
      adminNotificationApi.getSettings(accessToken),
      adminAuthApi.getMe(accessToken),
    ]);
    const canTest = currentUser.role === "admin" || currentUser.permissions.includes("admin:notifications:test");
    return <AdminNotificationSettingsView settings={settings} canTest={canTest} />;
  } catch {
    return (
      <section className="border-border bg-bg-primary shadow-soft rounded-lg border p-5 sm:p-6">
        <h1 className="text-text-primary text-2xl font-bold">Настройки уведомлений</h1>
        <p role="alert" className="text-text-secondary mt-3 leading-7">
          Не удалось загрузить настройки уведомлений. Проверьте подключение и права доступа.
        </p>
        <a className="text-accent-primary mt-4 inline-block font-semibold" href="/admin/notifications/settings">
          Попробовать снова
        </a>
      </section>
    );
  }
}
