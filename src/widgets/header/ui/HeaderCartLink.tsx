"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShoppingBag } from "lucide-react";
import { useCartStore } from "@/entities/cart";
import { ROUTES } from "@/shared/config";
import { toPriceFormat } from "@/shared/lib/format";
import { useIsHydrated } from "@/shared/lib/hooks";
import { getStoredAccessToken, getStoredRefreshToken } from "@/shared/ui";

export const HeaderCartLink = () => {
  const isHydrated = useIsHydrated();
  const pathname = usePathname() || "";
  const isActive = pathname === ROUTES.CART;
  const summary = useCartStore((state) => state.summary);
  const isAuth = isHydrated && hasValidStoredAccessToken();
  const itemsCount = isAuth ? summary.items_count : 0;
  const cartTotal = summary.final_price ?? summary.subtotal ?? "0";

  useEffect(() => {
    // Checkout refreshes its quote and customer details together.
    if (pathname === ROUTES.CHECKOUT) return;

    const refresh = () => {
      if (document.visibilityState !== "visible" || !hasValidStoredAccessToken()) return;
      const store = useCartStore.getState();
      if (!store.isLoading && !store.pendingAction) void store.fetchCart();
    };

    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [pathname]);

  const hasItems = itemsCount > 0;
  return (
    <Link
      aria-current={isActive ? "page" : undefined}
      className={`group relative hidden flex-col items-center justify-center rounded-xl p-2 text-xs font-semibold transition active:scale-95 lg:flex ${
        isActive ? "bg-emerald-50 text-emerald-700" : "text-slate-700 hover:bg-emerald-50 hover:text-emerald-700"
      }`}
      prefetch={false}
      href={isAuth ? ROUTES.CART : `${ROUTES.LOGIN}?next=${encodeURIComponent(ROUTES.CART)}`}
      aria-label={hasItems ? `Корзина на ${toPriceFormat(cartTotal)}, позиций — ${itemsCount}` : "Корзина"}
    >
      <span className="relative mb-0.5 block">
        <ShoppingBag size={20} className="transition-transform group-hover:scale-110" />
        {hasItems ? (
          <span className="absolute -top-1.5 -right-2.5 flex size-4.5 min-w-4.5 items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-extrabold leading-none text-white shadow-sm ring-2 ring-white">
            {formatCartCount(itemsCount)}
          </span>
        ) : null}
      </span>
      <span>Корзина</span>
    </Link>
  );
};

const hasValidStoredAccessToken = (): boolean =>
  Boolean(getStoredAccessToken() || getStoredRefreshToken());

const formatCartCount = (count: number): string => {
  if (count > 99) {
    return "99+";
  }
  return String(count);
};
