import type { AddressListResponse } from "@/entities/profile";
import { AuthGuard, PageLoading } from "@/shared/ui";
import { Footer } from "@/widgets/footer";
import { ProfileAddressesView } from "./ProfileAddressesView";

const emptyAddresses: AddressListResponse = {
  items: [],
  total: 0,
  limit: 10,
  offset: 0,
};

export const ProfileAddressesPage = () => {
  return (
    <AuthGuard fallback={<PageLoading />}>
      <ProfileAddressesView initialAddresses={emptyAddresses} />
      <Footer showAdvantages={false} />
    </AuthGuard>
  );
};
