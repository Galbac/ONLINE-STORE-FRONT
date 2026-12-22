import { Suspense } from "react";
import { PageLoading } from "@/shared/ui/page-loading";
import { CheckoutPage } from "@/widgets/checkout";

export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <CheckoutPage />
    </Suspense>
  );
}
