import { CartPage } from "@/widgets/cart";

export default async function Page({ searchParams }: { searchParams: Promise<{ coupon?: string }> }) {
  const id = Number((await searchParams).coupon);
  return <CartPage couponId={Number.isSafeInteger(id) && id > 0 ? id : null} />;
}
