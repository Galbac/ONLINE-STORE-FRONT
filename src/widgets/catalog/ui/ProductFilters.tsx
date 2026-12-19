"use client";

import { type ReactNode, useState } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { cn } from "@/shared/config";

export const ProductFilters = ({ children, activeCount }: { children: ReactNode; activeCount: number }) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="min-w-0 lg:sticky lg:top-[calc(var(--store-header-height,10rem)+1rem)] lg:max-h-[calc(100dvh-var(--store-header-height,10rem)-2rem)] lg:self-start lg:overflow-y-auto">
      <button
        type="button"
        className="border-border text-text-primary flex min-h-11 w-full items-center gap-2 rounded-xl border bg-white px-4 text-sm font-bold lg:hidden"
        aria-expanded={expanded}
        aria-controls="product-filters"
        onClick={() => setExpanded(current => !current)}
      >
        <SlidersHorizontal size={17} aria-hidden="true" />
        Фильтры
        {activeCount > 0 && (
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">{activeCount}</span>
        )}
        <ChevronDown size={17} aria-hidden="true" className={cn("ml-auto", expanded && "rotate-180")} />
      </button>
      <div id="product-filters" className={cn("mt-3 lg:mt-0 lg:block", !expanded && "hidden")}>
        {children}
      </div>
    </div>
  );
};
