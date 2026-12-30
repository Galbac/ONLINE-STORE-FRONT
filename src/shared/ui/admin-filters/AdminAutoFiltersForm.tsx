"use client";

import { guardNavigation } from "@/shared/lib/useUnsavedChanges";

import { useEffect, useId, useLayoutEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, RotateCcw, SlidersHorizontal } from "lucide-react";
import { cn } from "@/shared/config/cn";

export interface AdminAutoFiltersFormProps {
  action: string;
  resetHref?: string;
  children: ReactNode;
  className?: string;
  showReset?: boolean;
  debounceMs?: number;
  compact?: boolean;
  shortcuts?: readonly { field: string; value: string; label: string }[];
  mobileFilters?: { page: string; q: string };
  error?: string | undefined;
}

export const AdminAutoFiltersForm = ({
  action,
  resetHref,
  children,
  className,
  showReset = true,
  debounceMs = 300,
  compact = false,
  mobileFilters,
  error,
  shortcuts,
}: AdminAutoFiltersFormProps) => {
  const formRef = useRef<HTMLFormElement>(null);
  const fieldsId = useId();
  const activeCount = Object.entries(mobileFilters ?? {}).filter(
    ([key, value]) => key !== "q" && key !== "page" && key !== "limit" && typeof value === "string" && value.trim(),
  ).length;
  const [expanded, setExpanded] = useState(Boolean(error));
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const queryKey = useSearchParams().toString();
  const submittedQuery = useRef<string | null>(queryKey);
  const [formVersion, setFormVersion] = useState(0);

  const cancelDebounce = () => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  };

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

    if (query === submittedQuery.current) return;
    if (submittedQuery.current === null && newUrl === window.location.pathname + window.location.search) return;
    guardNavigation(() => {
      submittedQuery.current = query;
      startTransition(() => router.push(newUrl, { scroll: false }));
    });
  };

  // Мгновенная отправка по нажатию Enter
  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    cancelDebounce();
    applyFilters();
  };

  // Мгновенная реакция на селекты, даты, радио и чекбоксы
  const handleChange = (e: React.ChangeEvent<HTMLFormElement>) => {
    const target = e.target;
    const tagName = target.tagName.toLowerCase();
    const type = (target as unknown as HTMLInputElement).type?.toLowerCase();

    if (tagName === "select" || type === "date" || type === "checkbox" || type === "radio") {
      cancelDebounce();
      applyFilters();
    }
  };

  // Реакция на текстовые поля (поиск по совпадению) с debounce 300 мс
  const handleInput = (e: React.FormEvent<HTMLFormElement>) => {
    const target = e.target as unknown as HTMLInputElement;
    const tagName = target.tagName.toLowerCase();
    const type = target.type?.toLowerCase();

    if (tagName === "input" && (type === "search" || type === "text" || !type)) {
      cancelDebounce();
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        applyFilters();
      }, debounceMs);
    }
  };

  useLayoutEffect(() => {
    // Собственный ответ может прийти уже после следующего ввода. Сбрасываем поля только при внешней навигации.
    if (submittedQuery.current !== queryKey) {
      cancelDebounce();
      setFormVersion(version => version + 1);
    }
    submittedQuery.current = null;
  }, [queryKey]);

  useEffect(() => {
    const handlePageShow = () => {
      formRef.current?.reset();
    };
    let restoreFrame = 0;
    const handlePopState = () => {
      cancelDebounce();
      // Браузер может восстановить старые значения полей уже после popstate.
      cancelAnimationFrame(restoreFrame);
      restoreFrame = requestAnimationFrame(handlePageShow);
    };
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("pageshow", handlePageShow);
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (navigation?.type === "back_forward") handlePageShow();
    return () => {
      cancelAnimationFrame(restoreFrame);
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("pageshow", handlePageShow);
      cancelDebounce();
    };
  }, []);

  return (
    <form
      key={formVersion}
      ref={formRef}
      action={action}
      aria-busy={isPending}
      onSubmit={handleSubmit}
      onChange={handleChange}
      onInput={handleInput}
      className={cn(
        "border-border bg-bg-primary rounded-xl border p-4 shadow-soft relative",
        mobileFilters && "shift-search",
        compact && "shift-compact",
        className,
      )}
      data-expanded={expanded}
      method="get"
    >
      <input name="page" type="hidden" value="1" />

      {mobileFilters && (
        <button
          type="button"
          className={cn("shift-filter-button", !compact && "md:hidden")}
          aria-label={expanded ? "Свернуть фильтры" : "Открыть фильтры"}
          aria-controls={fieldsId}
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
        >
          <SlidersHorizontal aria-hidden size={17} />
          <span className={compact ? "max-md:sr-only" : "sr-only"}>Фильтры</span>
          {activeCount > 0 && (
            <span className="shift-filter-number rounded-full bg-accent-light px-2 py-0.5 text-xs text-accent-hover">
              <span className="sr-only">Применено условий </span>{activeCount}
            </span>
          )}
          {expanded && <ChevronDown size={15} className="rotate-180" />}
        </button>
      )}

      <div id={fieldsId} className={mobileFilters ? "shift-fields" : undefined}>
        {children}
        {error && <p role="alert" className="mt-3 text-sm font-medium text-rose-700">{error}</p>}
        <div className="mt-3 flex flex-wrap justify-end gap-2 pt-1">
          {mobileFilters && <button type="button" className={cn("min-h-11 rounded-xl bg-accent-primary px-4 text-sm font-bold text-white", !compact && "md:hidden")}
            onClick={() => { cancelDebounce(); applyFilters(); setExpanded(false); }}>К результатам</button>}
          {showReset && resetHref && (
            <Link
              scroll={false}
              className="border-border hover:bg-bg-hover inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-bold transition text-slate-600 hover:text-slate-900 md:min-h-8"
              href={resetHref}
              onClick={() => {
                cancelDebounce();
                formRef.current?.reset();
              }}
            >
              <RotateCcw size={12} />
              Сбросить фильтры
            </Link>
          )}
        </div>
      </div>
      {shortcuts && !expanded && (
        <div className={cn("shift-presets", !compact && "md:hidden")} role="group" aria-label="Быстрые фильтры">
          <Link href={resetHref ?? action} scroll={false} onClick={cancelDebounce}
            aria-current={!activeCount && !mobileFilters?.q ? "true" : undefined}>Все</Link>
          {shortcuts.map(({ field, value, label }) => {
            const selected = new URLSearchParams(queryKey).get(field) === value;
            return (
              <button type="button" key={label} aria-pressed={selected} onClick={() => {
                const select = formRef.current?.elements.namedItem(field);
                if (!(select instanceof HTMLSelectElement)) return;
                select.value = select.value === value ? "" : value;
                cancelDebounce();
                applyFilters();
              }}>{label}</button>
            );
          })}
          {compact && (activeCount > 0 || mobileFilters?.q) && (
            <Link href={resetHref ?? action} scroll={false} onClick={cancelDebounce}
              className="inline-flex items-center gap-1 text-accent-primary">
              <RotateCcw size={14} />Сбросить фильтры
            </Link>
          )}
        </div>
      )}
    </form>
  );
};
