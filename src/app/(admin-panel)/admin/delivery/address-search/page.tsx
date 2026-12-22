import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminAuthApi } from "@/entities/admin-auth";
import { ROUTES } from "@/shared/config";
import { DeliveryTabs } from "@/widgets/admin-delivery-settings";
import { AddressSearchSettings, getOverview } from "@/widgets/admin-address-search";

export const dynamic = "force-dynamic";

export default async function Page() {
  const token = (await cookies()).get("admin_access_token")?.value;
  if (!token) redirect(ROUTES.ADMIN_LOGIN);
  try {
    const [user, overview] = await Promise.all([adminAuthApi.getMe(token), getOverview(1, token)]);
    const canUpdate = user.role === "admin" || user.permissions.includes("admin:delivery:update");
    return <AddressSearchSettings initial={overview} canUpdate={canUpdate} />;
  } catch {
    return <section className="space-y-6">
      <DeliveryTabs />
      <p role="alert" className="text-error">Не удалось загрузить настройки поиска адресов.</p>
    </section>;
  }
}
