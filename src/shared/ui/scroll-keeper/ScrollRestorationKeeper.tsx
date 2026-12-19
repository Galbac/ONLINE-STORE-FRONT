"use client";

import { useLayoutEffect, useRef } from "react";
import { usePathname } from "next/navigation";

export const ScrollRestorationKeeper = () => {
  const pathname = usePathname();
  const previous = useRef(pathname);

  useLayoutEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    if (!location.hash && (pathname.startsWith("/product/") || pathname.startsWith("/admin/"))) {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [pathname]);

  return null;
};
