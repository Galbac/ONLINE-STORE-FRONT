import { AdminLoginPage } from "@/widgets/admin-login";

export { adminMetadata as metadata, adminViewport as viewport } from "@/shared/config/adminApp";

export const dynamic = "force-dynamic";

export default function Page() {
  return <AdminLoginPage />;
}
