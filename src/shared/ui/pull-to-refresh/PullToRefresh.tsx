"use client";

import { guardNavigation } from "@/shared/lib/useUnsavedChanges";

import { Suspense, useEffect, useRef, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";

interface PullToRefreshProps {
  children: React.ReactNode;
}

export const PullToRefresh = ({ children }: PullToRefreshProps) => {
  const router = useRouter();
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [isRefreshing, startRefresh] = useTransition();
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const distanceRef = useRef(0);
  const frameRef = useRef<number | null>(null);

  const reset = () => {
    startRef.current = null;
    distanceRef.current = 0;
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    setPullDistance(0);
  };

  useEffect(() => {
    if (!isRefreshing) setPullDistance(0);
  }, [isRefreshing]);

  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
  }, []);

  const handleTouchStart = (e: React.TouchEvent) => {
    reset();
    const touch = e.touches[0];
    if (!touch || e.touches.length !== 1 || isRefreshing || window.scrollY !== 0) return;
    if (e.target instanceof Element) {
      if (e.target.closest("form, input, textarea, select, button, a, [contenteditable], [role=dialog], [role=slider], [data-no-pull-to-refresh]")) return;
      for (let node: Element | null = e.target; node && node !== document.body; node = node.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) return;
      }
    }
    startRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const start = startRef.current;
    if (!start || isRefreshing) return;
    const touch = e.touches[0];
    if (!touch || e.touches.length !== 1 || window.scrollY !== 0) { reset(); return; }
    const dy = touch.clientY - start.y;
    const dx = Math.abs(touch.clientX - start.x);
    if (dx > 8 && dx > Math.abs(dy)) { reset(); return; }
    distanceRef.current = Math.max(0, Math.min(75, dy * 0.45));
    if (frameRef.current === null) {
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = null;
        setPullDistance(distanceRef.current);
      });
    }
  };

  const handleTouchEnd = () => {
    const shouldRefresh = startRef.current !== null && distanceRef.current > 55 && !isRefreshing;
    reset();
    if (shouldRefresh) guardNavigation(() => startRefresh(() => {
      router.refresh();
      setRefreshVersion(refreshVersion + 1);
    }));
  };

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={reset}
      className="relative"
    >
        <div
          role="status"
          aria-live="polite"
          aria-hidden={pullDistance === 0 && !isRefreshing}
          className="pointer-events-none absolute top-0 left-1/2 z-40 flex justify-center motion-reduce:transition-none"
          style={{ opacity: pullDistance > 0 || isRefreshing ? 1 : 0, transform: `translate3d(-50%, ${isRefreshing ? 12 : pullDistance - 40}px, 0)` }}
        >
          <div className="flex items-center gap-2 rounded-full bg-white/90 border border-slate-200 px-3 py-1 text-xs font-semibold text-emerald-700 shadow-sm">
            <Loader2 size={15} className="animate-spin text-emerald-600 motion-reduce:animate-none" aria-hidden="true" />
            <span>{isRefreshing ? "Обновление..." : pullDistance > 55 ? "Отпустите для обновления" : "Потяните для обновления"}</span>
          </div>
        </div>
      <Suspense key={refreshVersion} fallback={null}>{children}</Suspense>
    </div>
  );
};
