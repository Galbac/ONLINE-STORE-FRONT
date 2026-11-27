import { ProfileLoyaltyPage } from "@/widgets/profile-loyalty";
import { AuthGuard } from "@/shared/ui";

export const dynamic = "force-dynamic";

export default function Page() {
  return <AuthGuard><ProfileLoyaltyPage /></AuthGuard>;
}
