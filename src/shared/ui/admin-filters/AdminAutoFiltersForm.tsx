"use client";

import { guardNavigation } from "@/shared/lib/useUnsavedChanges";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Loader2, RotateCcw, SlidersHorizontal } from "lucide-react";
import { cn } from "@/shared/config/cn";

export interface AdminAutoFiltersFormProps {
  action: string;
  resetHref?: string;
  children: ReactNode;
  className?: string;
  showReset?: boolean;
  debounceMs?: number;
  mobileFilters?: { page: string; q: string };
}

let pendingFocus: { url: string; name: string; start: number | null; end: number | null } | null = null;

export const AdminAutoFiltersForm = ({
  action,
  resetHref,
  children,
  className,
  showReset = true,
  debounceMs = 300,
  mobileFilters,
}: AdminAutoFiltersFormProps) => {
  const formRef = useRef<HTMLFormElement>(null);
  const fieldsId = useId();
  const activeCount = Object.entries(mobileFilters ?? {}).filter(
    ([key, value]) => key !== "page" && key !== "limit" && typeof value === "string" && value.trim(),
  ).length;
  const [expanded, setExpanded] = useState(activeCount > 0);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const queryKey = useSearchParams().toString();

  // Функция автоматического сбора и применения параметров
  const applyFilters = () => {
    if (!formRef.current) return;
    const formData = new FormData(formRef.current);
    const params = new URLSearchParams();

    formData.forEach((value, key) => {
      const strVal = String(value).trim();
      // Игнорируем пустые поля
      if (strVal !== "") {
        // При смене фильтров всегда сбрасываем страницу на 1
        if (key === "page") {
          params.set("page", "1");
        } else {
          params.set(key, strVal);
        }
      }
    });

    const limit = new URLSearchParams(queryKey).get("limit");
    if (limit) params.set("limit", limit);
    const query = params.toString();
    const newUrl = query ? `${action}?${query}` : action;

    if (newUrl === window.location.pathname + window.location.search) return;
    const active = document.activeElement;
    pendingFocus = active instanceof HTMLInputElement && active.form === formRef.current
      ? { url: newUrl, name: active.name, start: active.selectionStart, end: active.selectionEnd }
      : null;
    guardNavigation(() => startTransition(() => router.push(newUrl, { scroll: false })));
  };

  // Мгновенная отправка по нажатию Enter
  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    applyFilters();
  };

  // Мгновенная реакция на селекты, даты, радио и чекбоксы
  const handleChange = (e: React.ChangeEvent<HTMLFormElement>) => {
    const target = e.target;
    const tagName = target.tagName.toLowerCase();
    const type = (target as unknown as HTMLInputElement).type?.toLowerCase();

    if (tagName === "select" || type === "date" || type === "checkbox" || type === "radio") {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      applyFilters();
    }
  };

  // Реакция на текстовые поля (поиск по совпадению) с debounce 300 мс
  const handleInput = (e: React.FormEvent<HTMLFormElement>) => {
    const target = e.target as unknown as HTMLInputElement;
    const tagName = target.tagName.toLowerCase();
    const type = target.type?.toLowerCase();

    if (tagName === "input" && (type === "search" || type === "text" || !type)) {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        applyFilters();
      }, debounceMs);
    }
  };

  useEffect(() => {
    const focus = pendingFocus;
    pendingFocus = null;
    if (focus?.url === window.location.pathname + window.location.search && document.activeElement === document.body) {
      const input = formRef.current?.elements.namedItem(focus.name);
      if (input instanceof HTMLInputElement) {
        input.focus({ preventScroll: true });
        if (focus.start !== null && focus.end !== null) input.setSelectionRange(focus.start, focus.end);
      }
    }
    const handlePageShow = () => {
      formRef.current?.reset();
    };
    window.addEventListener("pageshow", handlePageShow);
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (navigation?.type === "back_forward") handlePageShow();
    return () => {
      window.removeEventListener("pageshow", handlePageShow);
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [queryKey]);

  return (
    <form
      key={queryKey}
      ref={formRef}
      action={action}
      aria-busy={isPending}
      onSubmit={handleSubmit}
      onChange={handleChange}
      onInput={handleInput}
      className={cn(
        "border-border bg-bg-primary rounded-xl border p-4 shadow-soft relative transition-opacity",
        mobileFilters && "max-md:p-3",
        isPending && "opacity-85",
        className,
      )}
      method="get"
    >
      <input name="page" type="hidden" value="1" />

      {mobileFilters && (
        <button
          type="button"
          className="flex min-h-11 w-full items-center gap-2 text-sm font-bold md:hidden"
          aria-controls={fieldsId}
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
        >
          <SlidersHorizontal aria-hidden size={17} />
          Поиск и фильтры
          {activeCount > 0 && (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800">
              <span className="sr-only">Применено условий </span>{activeCount}
            </span>
          )}
          <ChevronDown aria-hidden size={18} className={cn("ml-auto", expanded && "rotate-180")} />
        </button>
      )}

      <div id={fieldsId} className={cn(mobileFilters && (expanded ? "max-md:pt-3" : "max-md:hidden"))}>
        {children}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2 text-xs text-text-muted">
            {isPending ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-600">
                <Loader2 className="animate-spin" size={13} />
                Обновление списка...
              </span>
            ) : null}
          </div>

          {showReset && resetHref && (
            <Link
              scroll={false}
              className="border-border hover:bg-bg-hover inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-bold transition text-slate-600 hover:text-slate-900 md:min-h-8"
              href={resetHref}
              onClick={() => {
                if (debounceTimerRef.current) {
                  clearTimeout(debounceTimerRef.current);
                  debounceTimerRef.current = null;
                }
              }}
            >
              <RotateCcw size={12} />
              Сбросить фильтры
            </Link>
          )}
        </div>
      </div>
    </form>
  );
};
