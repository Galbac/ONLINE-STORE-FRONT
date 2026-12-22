"use client";

import { useLayoutEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { ROUTES } from "@/shared/config";

export const ScrollRestorationKeeper = () => {
  const pathname = usePathname();
  const previous = useRef(pathname);

  useLayoutEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    const startAtTop =
      pathname === ROUTES.CHECKOUT ||
      pathname === ROUTES.PROFILE_ORDERS ||
      pathname === ROUTES.PROFILE ||
      pathname === ROUTES.PROFILE_NOTIFICATIONS ||
      pathname === ROUTES.FAVORITES ||
      pathname === "/favorites" ||
      pathname === ROUTES.CART ||
      pathname.startsWith("/product/") ||
      pathname.startsWith("/admin/");
    if (!location.hash && startAtTop) {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [pathname]);

  return null;
};
