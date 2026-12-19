"use client";

import { guardNavigation } from "@/shared/lib/useUnsavedChanges";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Clock,
  LayoutGrid,
  Loader2,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useStoreBranch } from "@/entities/delivery";
import { apiClient, API_ENDPOINTS } from "@/shared/api";
import { ROUTES } from "@/shared/config";
import { toPriceFormat } from "@/shared/lib/format";

interface SuggestionCategory {
  id: number;
  name: string;
  slug: string;
}

interface SuggestionProduct {
  id: number;
  name: string;
  slug: string;
  article?: string | null;
  price: string | number;
  preview_image_url?: string | null;
}

interface SearchSuggestionsResponse {
  query: string;
  categories: SuggestionCategory[];
  products: SuggestionProduct[];
}

export interface HeaderSearchProps {
  defaultValue?: string | undefined;
  placeholder?: string | undefined;
  className?: string | undefined;
}

const RECENT_SEARCHES_STORAGE_KEY = "grocery_recent_searches";

const highlightMatch = (text: string, query: string): React.ReactNode => {
  if (!query.trim()) return text;
  const index = text.toLowerCase().indexOf(query.toLowerCase().trim());
  if (index === -1) return text;
  const before = text.slice(0, index);
  const match = text.slice(index, index + query.trim().length);
  const after = text.slice(index + query.trim().length);
  return (
    <>
      {before}
      <span className="font-extrabold text-emerald-600 underline decoration-emerald-500/40">
        {match}
      </span>
      {after}
    </>
  );
};

export const HeaderSearch = ({
  defaultValue,
  placeholder = "Поиск товаров...",
  className,
}: HeaderSearchProps) => {
  const router = useRouter();
  const storeId = useStoreBranch((state) => state.selectedStore?.id);
  const [query, setQuery] = useState(defaultValue ?? "");
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<SearchSuggestionsResponse | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [dynamicPopularSearches, setDynamicPopularSearches] = useState<string[]>([]);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Загрузка пользовательской истории поиска
  useEffect(() => {
    try {
      const stored = localStorage.getItem(RECENT_SEARCHES_STORAGE_KEY);
      if (stored) {
        setRecentSearches(JSON.parse(stored));
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (!isOpen || query.trim()) return;
    let active = true;
    apiClient
      .get<string[]>(API_ENDPOINTS.PRODUCT.SEARCH_POPULAR, { limit: 8 })
      .then((items) => {
        if (active && Array.isArray(items)) setDynamicPopularSearches(items);
      })
      .catch(() => {
        if (active) setDynamicPopularSearches([]);
      });
    return () => {
      active = false;
    };
  }, [isOpen, query]);

  // Горячая клавиша Cmd/Ctrl + K и клавиша Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Cmd/Ctrl + K
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        setIsOpen(true);
      }
      if (e.key === "Escape" && containerRef.current?.contains(document.activeElement)) {
        inputRef.current?.focus();
        setIsOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Клик вне контейнера (useClickOutside)
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const saveRecentSearch = (term: string) => {
    try {
      const cleanTerm = term.trim();
      if (!cleanTerm) return;
      const updated = [
        cleanTerm,
        ...recentSearches.filter((item) => item.toLowerCase() !== cleanTerm.toLowerCase()),
      ].slice(0, 5);
      setRecentSearches(updated);
      localStorage.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(updated));
    } catch {}
  };

  const clearRecentSearches = () => {
    try {
      setRecentSearches([]);
      localStorage.removeItem(RECENT_SEARCHES_STORAGE_KEY);
    } catch {}
  };

  const trackSearch = (term: string) => {
    void apiClient
      .post<{ query: string }, { tracked: boolean }>(API_ENDPOINTS.PRODUCT.SEARCH_TRACK, {
        query: term,
      })
      .catch(() => {});
  };

  // Поиск саджестов с debounce 200ms
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions(null);
      return;
    }

    let active = true;
    setSuggestions(null);
    const timer = setTimeout(async () => {
      setIsLoading(true);
      try {
        const data = await apiClient.get<SearchSuggestionsResponse>(
          API_ENDPOINTS.PRODUCT.SEARCH_SUGGESTIONS(trimmed),
          storeId ? { store_id: storeId } : undefined,
        );
        if (!active) return;
        setSuggestions(data);
        if (data.categories.length > 0 || data.products.length > 0) {
          setIsOpen(true);
        }
      } catch {
        if (active) setSuggestions(null);
      } finally {
        if (active) setIsLoading(false);
      }
    }, 200);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, storeId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      saveRecentSearch(trimmed);
      trackSearch(trimmed);
      setIsOpen(false);
      inputRef.current?.blur();
      guardNavigation(() => router.push(`${ROUTES.SEARCH}?q=${encodeURIComponent(trimmed)}`));
    }
  };

  const handleSelectSearch = (term: string, shouldTrack = true) => {
    saveRecentSearch(term);
    if (shouldTrack) trackSearch(term);
    setQuery(term);
    setIsOpen(false);
    inputRef.current?.blur();
    guardNavigation(() => router.push(`${ROUTES.SEARCH}?q=${encodeURIComponent(term)}`));
  };

  const hasOverlay =
    isOpen &&
    (Boolean(query.trim()) || recentSearches.length > 0 || dynamicPopularSearches.length > 0);

  return (
    <>
      {/* Полупрозрачный оверлей-бэкдроп при открытом поиске */}
      {hasOverlay && (
        <div
          aria-hidden="true"
          className="animate-in fade-in-0 fixed inset-0 z-40 bg-black/25 backdrop-blur-[2px] transition-opacity duration-200"
          onClick={() => setIsOpen(false)}
        />
      )}

      <div
        className={`relative w-full ${hasOverlay ? "z-50" : "z-10"} ${className || ""}`}
        ref={containerRef}
      >
        <form
          className="group relative flex w-full items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70 shadow-xs transition-all duration-200 focus-within:border-emerald-500 focus-within:bg-white focus-within:ring-3 focus-within:ring-emerald-500/15"
          onSubmit={handleSubmit}
        >
          <label className="sr-only" htmlFor="header-site-search">
            Поиск товаров
          </label>

          {/* Иконка лупы внутри поля слева */}
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 shrink-0 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-emerald-600"
            size={18}
          />

          <input
            ref={inputRef}
            autoComplete="off"
            className="h-11 w-full bg-transparent pr-10 pl-10 text-sm text-slate-800 outline-none placeholder:text-slate-500"
            id="header-site-search"
            inputMode="search"
            name="q"
            placeholder={placeholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setIsOpen(true)}
            type="text"
          />

          {/* Правая панель: индикатор загрузки, кнопка очистки, хоткей Cmd+K */}
          <div className="absolute top-1/2 right-3 flex -translate-y-1/2 items-center gap-1.5">
            {isLoading ? (
              <Loader2 className="size-4 animate-spin text-emerald-600" />
            ) : query ? (
              <button
                className="cursor-pointer rounded-full p-0.5 text-slate-400 transition hover:bg-slate-200/50 hover:text-slate-600"
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
                type="button"
                aria-label="Очистить поиск"
              >
                <X size={15} />
              </button>
            ) : null}

            <div className="hidden items-center gap-0.5 rounded-md border border-slate-200 bg-white/90 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-400 shadow-2xs select-none lg:flex">
              <span>⌘</span>
              <span>K</span>
            </div>
          </div>
        </form>

        {/* Выпадающий блок: недавние запросы и часто ищут */}
        {isOpen &&
          !query.trim() &&
          (recentSearches.length > 0 || dynamicPopularSearches.length > 0) && (
            <div className="animate-in fade-in-0 zoom-in-95 absolute top-full right-0 left-0 z-50 mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl duration-150">
              {recentSearches.length > 0 && (
                <div className="mb-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                      <Clock size={12} className="text-slate-400" />
                      Вы недавно искали
                    </span>
                    <button
                      type="button"
                      onClick={clearRecentSearches}
                      className="flex cursor-pointer items-center gap-1 text-[11px] font-medium text-slate-400 transition hover:text-rose-600"
                    >
                      <Trash2 size={11} />
                      Очистить
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {recentSearches.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => handleSelectSearch(item)}
                        className="cursor-pointer rounded-xl border border-transparent bg-slate-100/80 px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:border-emerald-500 hover:bg-emerald-50/50 hover:text-emerald-700"
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {dynamicPopularSearches.length > 0 && (
                <div>
                  <span className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    <Sparkles size={12} className="text-amber-500" />
                    Часто ищут
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {dynamicPopularSearches.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => handleSelectSearch(item, false)}
                        className="cursor-pointer rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-emerald-500 hover:bg-emerald-50/50 hover:text-emerald-700"
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

        {/* Выпадающий блок: результаты автокомплита */}
        {isOpen && suggestions && (
          <div className="animate-in fade-in-0 zoom-in-95 absolute top-full right-0 left-0 z-50 mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl duration-150">
            {suggestions.categories.length > 0 && (
              <div className="mb-3">
                <span className="px-3 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                  Категории
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {suggestions.categories.map((c) => (
                    <Link
                      key={c.id}
                      href={`/catalog?category_id=${c.id}`}
                      onClick={() => {
                        saveRecentSearch(query);
                        trackSearch(query);
                        setIsOpen(false);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                    >
                      <LayoutGrid size={13} className="text-emerald-600" />
                      {highlightMatch(c.name, query)}
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {suggestions.products.length > 0 && (
              <div>
                <span className="px-3 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                  Товары
                </span>
                <div className="mt-1.5 divide-y divide-slate-100">
                  {suggestions.products.map((p) => (
                    <Link
                      key={p.id}
                      href={ROUTES.PRODUCT(p.slug)}
                      onClick={() => {
                        saveRecentSearch(p.name);
                        trackSearch(query);
                        setIsOpen(false);
                      }}
                      className="group flex items-center justify-between gap-3 rounded-xl p-2.5 transition hover:bg-slate-50"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200/80 bg-slate-50 shadow-2xs">
                          {p.preview_image_url ? (
                            <Image
                              alt={p.name}
                              className="h-full w-full object-cover"
                              height={40}
                              src={p.preview_image_url}
                              width={40}
                            />
                          ) : (
                            <ShoppingBag size={18} className="text-emerald-600/70" />
                          )}
                        </div>
                        <div className="flex min-w-0 flex-col">
                          <span className="line-clamp-1 text-xs font-bold text-slate-800 transition group-hover:text-emerald-700">
                            {highlightMatch(p.name, query)}
                          </span>
                          {p.article ? (
                            <span className="font-mono text-[10px] text-slate-400">
                              Арт. {highlightMatch(p.article, query)}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <span className="shrink-0 text-xs font-extrabold text-slate-900">
                        {toPriceFormat(p.price)}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-2 border-t border-slate-100 pt-2 text-center">
              <button
                className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-emerald-700 transition hover:text-emerald-800"
                onClick={handleSubmit}
                type="button"
              >
                Все результаты по запросу «{query}»
                <ArrowRight size={13} />
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
};
