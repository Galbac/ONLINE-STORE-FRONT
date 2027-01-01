"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { PAGE_LIMITS, toPageSize } from "@/shared/lib/pagination";
import { cn } from "@/shared/config/cn";
import { guardNavigation } from "@/shared/lib/useUnsavedChanges";

export function useListPagination() {
  const searchParams = useSearchParams();
  const requested = Number(searchParams.get("page"));
  const page = Number.isSafeInteger(requested) && requested > 0 ? requested : 1;
  const limit = toPageSize(searchParams.get("limit"));

  const setPage = useCallback((next: number, filters: Record<string, string> = {}) => {
    const url = new URL(window.location.href);
    if (next === 1) url.searchParams.delete("page");
    else url.searchParams.set("page", String(next));
    for (const [key, value] of Object.entries(filters)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, []);
  const changeLimit = (size: number) => setPage(1, { limit: String(size) });
  return { page, setPage, limit, changeLimit, searchParams };
}

interface PaginationProps {
  page: number;
  pages: number;
  limit?: number;
  onLimitChange?: (limit: number) => void;
  keepPosition?: boolean;
  onPageChange?: (page: number) => void;
  className?: string;
  label?: string;
  scrollTarget?: string;
  disabled?: boolean;
}

export function pageNumbers(page: number, pages: number) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, "end", pages];
  if (page >= pages - 3) return [1, "start", pages - 4, pages - 3, pages - 2, pages - 1, pages];
  return [1, "start", page - 1, page, page + 1, "end", pages];
}

const control = "inline-flex h-9 min-w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 px-1.5 font-semibold text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-800 disabled:cursor-default disabled:opacity-40 sm:min-w-9";

export function Pagination({
  page, pages, limit, onLimitChange, keepPosition, onPageChange, className, label = "Страницы", scrollTarget, disabled,
}: PaginationProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [input, setInput] = useState("");
  const [editing, setEditing] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const previousTop = useRef<number | null>(null);
  useEffect(() => setInput(""), [page, pages, limit]);
  useLayoutEffect(() => {
    if (previousTop.current === null || !nav.current || disabled) return;
    const delta = nav.current.getBoundingClientRect().top - previousTop.current;
    previousTop.current = null;
    window.scrollBy({ top: delta, behavior: "instant" });
  }, [page, limit, disabled]);
  if (pages <= 1 && !limit) return null;

  const busy = pending || disabled;
  const target = Number(input);
  const canGo = (n: number) => !busy && Number.isSafeInteger(n) && n >= 1 && n <= pages && n !== page;
  const go = (n: number, newLimit?: number) => {
    if (busy || (newLimit === undefined && !canGo(n))) return;
    guardNavigation(() => {
      setInput("");
      if (keepPosition && nav.current) previousTop.current = nav.current.getBoundingClientRect().top;
      startTransition(() => {
        if (newLimit !== undefined && onLimitChange) onLimitChange(newLimit);
        else if (newLimit === undefined && onPageChange) onPageChange(n);
        else {
          const url = new URL(window.location.href);
          url.searchParams.set("page", String(n));
          if (newLimit !== undefined) url.searchParams.set("limit", String(newLimit));
          router.push(url.pathname + url.search, { scroll: false });
        }
      });
      if (keepPosition) return;
      const element = scrollTarget && document.getElementById(scrollTarget);
      if (element) element.scrollIntoView({ block: "start" });
      else window.scrollTo({ top: 0, behavior: "instant" });
    });
  };

  return (
    <nav ref={nav} aria-label={label} aria-busy={busy} className={cn("flex min-w-0 max-w-full flex-wrap items-center justify-center gap-3 text-xs tabular-nums sm:text-sm", className)}>
      {limit !== undefined && (
        <label className="inline-flex items-center gap-2 whitespace-nowrap text-slate-600">
          На странице
          <select aria-label="Записей на странице" value={limit} disabled={busy}
            onChange={(event) => go(1, Number(event.target.value))}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2 font-semibold text-slate-800">
            {PAGE_LIMITS.map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
      )}
      {pages > 1 && <>
        <div className="flex max-w-full flex-wrap items-center justify-center gap-1">
          <button type="button" className={control} disabled={!canGo(page - 1)} aria-label="Предыдущая страница" onClick={() => go(page - 1)}>
            <ChevronLeft size={16} aria-hidden />
          </button>
          {pageNumbers(page, pages).map((number) => typeof number === "string" ? (
            <span key={number} aria-hidden className="hidden px-0.5 text-slate-500 sm:inline">…</span>
          ) : (
            <button
              key={number}
              type="button"
              aria-label={`Страница ${number}`}
              aria-current={page === number ? "page" : undefined}
              className={cn(
                control,
                Math.abs(number - page) > 1 && "hidden sm:inline-flex",
                number !== page && pages >= 1000 && "max-sm:hidden",
                page === number && "bg-emerald-700 text-white shadow-sm hover:bg-emerald-700 hover:text-white disabled:opacity-100",
              )}
              disabled={!canGo(number)}
              onClick={() => go(number)}
            >
              {number}
            </button>
          ))}
          <button type="button" className={control} disabled={!canGo(page + 1)} aria-label="Следующая страница" onClick={() => go(page + 1)}>
            <ChevronRight size={16} aria-hidden />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            inputMode="numeric"
            maxLength={16}
            autoComplete="off"
            aria-label={`Номер страницы от 1 до ${pages}`}
            aria-invalid={!editing && input !== "" && (target < 1 || target > pages)}
            onFocus={() => setEditing(true)}
            onBlur={() => setEditing(false)}
            placeholder="Стр."
            disabled={busy}
            value={input}
            onChange={(event) => setInput(event.target.value.replace(/\D/g, ""))}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                go(target);
              }
            }}
            className="h-9 w-16 rounded-lg border border-slate-200 bg-white px-1 text-center text-slate-900 aria-invalid:border-rose-500"
          />
          <button type="button" disabled={!canGo(target)} onClick={() => go(target)}
            className="h-9 font-semibold text-emerald-700 hover:underline disabled:text-slate-400 disabled:no-underline">
            Перейти
          </button>
        </div>
      </>}
    </nav>
  );
}

export function PaginationFooter({ list }: {
  list: { page: number; pages: number; limit: number; total: number };
}) {
  const { page, pages, limit, total } = list;
  return (
    <div className="border-border flex flex-wrap items-center justify-between gap-3 border-t p-4">
      <p className="text-sm text-slate-600">
        {total && page <= pages ? `${(page - 1) * limit + 1}–${Math.min(page * limit, total)} из ${total}` : `0 из ${total}`}
      </p>
      <Pagination page={page} pages={pages} limit={limit} />
    </div>
  );
}
