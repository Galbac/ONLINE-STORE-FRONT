"use client";

import { useEffect, useState } from "react";
import { useLinkStatus } from "next/link";
import { guardNavigation } from "@/shared/lib/useUnsavedChanges";

export function LinkProgress({ recoverTo, className = "bottom-0" }: { recoverTo: string | undefined; className?: string }) {
  const { pending } = useLinkStatus();
  const [showProgress, setShowProgress] = useState(false);

  useEffect(() => {
    if (!pending) return;
    const reveal = window.setTimeout(() => setShowProgress(true), 350);
    return () => {
      window.clearTimeout(reveal);
      setShowProgress(false);
    };
  }, [pending]);

  useEffect(() => {
    if (!pending || !recoverTo || location.pathname === recoverTo) return;

    // A stalled transition can reuse the same pending request on another router.push.
    // A document navigation is independent of the router cache.
    const from = location.href;
    const timer = window.setTimeout(() => {
      if (location.href === from && navigator.onLine && !document.hidden) {
        guardNavigation(() => location.assign(recoverTo));
      }
    }, 3800);
    const cancel = () => window.clearTimeout(timer);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") cancel(); };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("click", cancel, true);
    document.addEventListener("input", cancel, true);
    window.addEventListener("popstate", cancel);
    window.addEventListener("pagehide", cancel);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      cancel();
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("click", cancel, true);
      document.removeEventListener("input", cancel, true);
      window.removeEventListener("popstate", cancel);
      window.removeEventListener("pagehide", cancel);
      document.removeEventListener("visibilitychange", cancel);
    };
  }, [pending, recoverTo]);

  if (!pending || !showProgress) return null;
  return (
    <span role="status" aria-label="Открываем раздел" className={`pointer-events-none absolute left-1/2 h-0.5 w-2/3 -translate-x-1/2 rounded-full bg-emerald-600 motion-safe:animate-pulse ${className}`} />
  );
}
