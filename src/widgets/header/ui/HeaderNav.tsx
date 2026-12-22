"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ROUTES, cn } from "@/shared/config";
import { apiClient } from "@/shared/api";

interface NavItem {
  href: string;
  label: string;
}

const baseNavItems: NavItem[] = [
  {
    href: `${ROUTES.CATALOG}?sort=popular`,
    label: "Популярное",
  },
  {
    href: `${ROUTES.CATALOG}?sort=newest`,
    label: "Новинки",
  },
  {
    href: ROUTES.CHECKOUT,
    label: "Доставка и оплата",
  },
  {
    href: ROUTES.PROFILE_ORDERS,
    label: "Мои заказы",
  },
];

export const HeaderNav = () => {
  const pathname = usePathname() || "";
  const [hasDiscounts, setHasDiscounts] = useState(true);

  useEffect(() => {
    let isMounted = true;
    apiClient
      .get<{ total?: number; items?: unknown[] }>("/api/products", {
        has_discount: true,
        limit: 1,
      })
      .then((res) => {
        if (!isMounted) return;
        const count = typeof res?.total === "number" ? res.total : (res?.items?.length ?? 0);
        setHasDiscounts(count > 0);
      })
      .catch(() => {
        if (isMounted) setHasDiscounts(true);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const items: NavItem[] = hasDiscounts
    ? [
        { href: `${ROUTES.CATALOG}?has_discount=true`, label: "Акции %" },
        { href: `${ROUTES.CATALOG}?sort=popular`, label: "Популярное" },
        { href: `${ROUTES.CATALOG}?sort=newest`, label: "Новинки" },
        { href: ROUTES.CHECKOUT, label: "Доставка и оплата" },
        { href: ROUTES.PROFILE_ORDERS, label: "Мои заказы" },
      ]
    : baseNavItems;

  return (
    <nav aria-label="Разделы магазина" className="mt-3 hidden items-center gap-6 border-t border-slate-100 pt-2 text-xs font-semibold text-slate-600 lg:flex">
      {items.map((item) => {
        const isActive =
          item.href === ROUTES.PROFILE_ORDERS
            ? pathname.startsWith(ROUTES.PROFILE_ORDERS)
            : item.href === ROUTES.CHECKOUT
            ? pathname === ROUTES.CHECKOUT
            : false;

        return (
          <Link
            prefetch={item.href === ROUTES.CHECKOUT || item.href === ROUTES.PROFILE_ORDERS ? false : null}
            className={cn(
              "relative inline-flex items-center gap-1 py-1 transition-colors",
              isActive
                ? "text-emerald-700 after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:bg-emerald-600"
                : "text-slate-600 hover:text-emerald-700"
            )}
            aria-current={isActive ? "page" : undefined}
            href={item.href}
            key={item.label}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
};
