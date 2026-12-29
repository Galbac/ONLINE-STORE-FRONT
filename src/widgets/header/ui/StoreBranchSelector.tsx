"use client";

import { useCallback, useEffect, useRef, useState, useMemo, useTransition, useId } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, ChevronDown, Clock, MapPin, Phone, Search, Store, X } from "lucide-react";
import { useDynamicStoreInfo } from "@/entities/settings";
import { PICKUP_POINTS_UPDATED_KEY, deliveryApi, useStoreBranch, type PickupPointResponse } from "@/entities/delivery";
import { useModalFocus } from "@/shared/lib/useModalFocus";
import { formatPhoneMask } from "@/shared/lib/format/phone";
import { isLoginRedirectPending } from "@/shared/api/client";

// Both header layouts stay mounted. Load and retry the list once for both.
export const useStoreBranchOptions = () => {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const isAuthPage = ["/login", "/register", "/forgot-password", "/reset-password"].includes(pathname) || pathname.startsWith("/register/");
  const [isPending, startTransition] = useTransition();
  const { selectedStore, setSelectedStore } = useStoreBranch();
  const [stores, setStores] = useState<PickupPointResponse[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const pendingStore = useRef<{ id: number; href: string } | null>(null);
  const [waitSeconds, setWaitSeconds] = useState(0);

  useEffect(() => {
    if (!isPending) return;
    // Reconcile a stalled streamed render while showing progress, without another request.
    const started = Date.now();
    const timer = window.setInterval(() => setWaitSeconds(Math.round((Date.now() - started) / 1000)), 1000);
    return () => {
      window.clearInterval(timer);
      setWaitSeconds(0);
    };
  }, [isPending]);

  const refreshStore = useCallback((id: number) => {
    pendingStore.current = { id, href: window.location.href };
    startTransition(() => router.refresh());
  }, [router, startTransition]);

  useEffect(() => {
    if (isPending) return;
    const expected = pendingStore.current;
    pendingStore.current = null;
    if (!expected || window.location.href !== expected.href ||
        useStoreBranch.getState().selectedStore?.id !== expected.id) return;

    // A late server render can leave the previous store's prices on screen. Retry only once.
    const rendered = document.querySelector<HTMLElement>("main[data-store-id]");
    if (rendered && rendered.dataset.storeId !== String(expected.id)) {
      startTransition(() => router.refresh());
    }
  }, [isPending, router, startTransition]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let idleId: number | undefined;
    let frameId: number | undefined;
    let afterLoad: (() => void) | undefined;
    const initializeStores = (items: PickupPointResponse[]) => {
      if (signal.aborted) return;
      setStores(items);
      const currentStore = useStoreBranch.getState().selectedStore;
      const cookieStoreId = Number(document.cookie.split(";")
        .map((cookie) => cookie.trim())
        .find((cookie) => cookie.startsWith("current_store_id="))
        ?.slice("current_store_id=".length));
      const nextStore = items.find((store) => store.id === currentStore?.id)
        ?? items.find((store) => store.id === cookieStoreId)
        ?? items[0];
      if (!nextStore) {
        useStoreBranch.getState().clearSelectedStore();
        if (!isAuthPage && (currentStore !== null || cookieStoreId > 0)) {
          startTransition(() => router.refresh());
        }
        return;
      }
      if (nextStore) {
        const serverStoreId = Number.isSafeInteger(cookieStoreId) && cookieStoreId > 0
          ? cookieStoreId
          : items[0]?.id;
        setSelectedStore(nextStore);
        if (!isAuthPage && serverStoreId !== nextStore.id) refreshStore(nextStore.id);
      }
    };
    const scheduleInitialization = (items: PickupPointResponse[]) => {
      // The store update also rerenders the app root; defer it past hydration.
      const initialize = () => initializeStores(items);
      if (typeof window.requestIdleCallback === "function") idleId = window.requestIdleCallback(initialize);
      else frameId = window.requestAnimationFrame(() => { frameId = window.requestAnimationFrame(initialize); });
    };
    let retryTimer: number | undefined;
    const loadStores = async (canRetry = true) => {
      try {
        setIsLoading(true);
        setLoadError(false);
        const res = await deliveryApi.getAllPickupPoints({ only_active: true }, signal);
        if (!signal.aborted && res.items) {
          afterLoad = () => scheduleInitialization(res.items);
          if (document.readyState === "complete") afterLoad();
          else window.addEventListener("load", afterLoad, { once: true });
        }
      } catch (err) {
        if (signal.aborted || isLoginRedirectPending()) return;
        // A navigation in WebKit can interrupt fetch just before pagehide.
        if (canRetry && err instanceof TypeError && navigator.onLine) {
          retryTimer = window.setTimeout(() => {
            retryTimer = undefined;
            if (!signal.aborted && !isLoginRedirectPending()) void loadStores(false);
          }, 250);
          return;
        }
        setLoadError(true);
        console.error("Failed to load pickup points:", err);
      } finally {
        if (!signal.aborted && retryTimer === undefined) setIsLoading(false);
      }
    };
    const abort = () => {
      controller.abort();
      window.clearTimeout(retryTimer);
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) setLoadAttempt((attempt) => attempt + 1);
    };
    const refreshPoints = (event: StorageEvent) => {
      if (event.key === PICKUP_POINTS_UPDATED_KEY) setLoadAttempt(attempt => attempt + 1);
    };
    window.addEventListener("storage", refreshPoints);
    window.addEventListener("pagehide", abort);
    window.addEventListener("pageshow", restore);
    void loadStores();
    return () => {
      abort();
      window.removeEventListener("storage", refreshPoints);
      window.removeEventListener("pagehide", abort);
      window.removeEventListener("pageshow", restore);
      if (afterLoad) window.removeEventListener("load", afterLoad);
      if (idleId !== undefined) window.cancelIdleCallback(idleId);
      if (frameId !== undefined) window.cancelAnimationFrame(frameId);
    };
  }, [setSelectedStore, router, startTransition, isAuthPage, loadAttempt, refreshStore]);

  const selectStore = (store: PickupPointResponse) => {
    if (selectedStore?.id === store.id) return;
    setSelectedStore(store);
    if (!isAuthPage) refreshStore(store.id);
  };

  return {
    stores, selectedStore, selectStore, isLoading, isPending, waitSeconds, loadError,
    retry: () => setLoadAttempt((attempt) => attempt + 1),
  };
};

export const StoreBranchSelector = ({
  stores, selectedStore, selectStore, isLoading, isPending, waitSeconds, loadError, retry, mobile = false,
}: ReturnType<typeof useStoreBranchOptions> & { mobile?: boolean }) => {
  const { workingHours } = useDynamicStoreInfo();
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const retryFocusPending = useRef(false);
  const dialogId = useId();
  const dialogRef = useModalFocus<HTMLDivElement>(isOpen, () => setIsOpen(false), true, triggerRef, mobile);

  useEffect(() => {
    if (!isOpen) {
      retryFocusPending.current = false;
      setSearchQuery("");
    }
    if (retryFocusPending.current && isOpen && !isLoading && !loadError) {
      const input = dialogRef.current?.querySelector<HTMLInputElement>("input");
      if (input) {
        input.focus({ preventScroll: true });
        retryFocusPending.current = false;
      }
    }
  }, [isOpen, isLoading, loadError, stores, dialogRef]);

  // Закрытие по клику вне контейнера
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const desktop = window.matchMedia("(min-width: 40rem)");
    const closeOnLayoutChange = () => setIsOpen(false);
    desktop.addEventListener("change", closeOnLayoutChange);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      desktop.removeEventListener("change", closeOnLayoutChange);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  const filteredStores = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || stores.length <= 2) return stores;
    return stores.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.address.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q),
    );
  }, [stores, searchQuery]);

  const handleSelectStore = (store: PickupPointResponse) => {
    setIsOpen(false);
    selectStore(store);
  };

  const canOpen = loadError || stores.length > 0;
  const singleStore = stores.length === 1;
  const displayStore = singleStore ? stores[0] : selectedStore;
  const displayText = displayStore?.name || displayStore?.address || "Выбрать магазин";
  const updating = isPending && waitSeconds > 0;
  const actionLabel = singleStore ? "Информация о магазине" : "Выбрать филиал магазина";

  return (
    <div className="relative inline-block h-8 w-[148px] shrink-0 text-left sm:w-[232px]" ref={containerRef}>
      {/* Кнопка открытия списка филиалов */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="group inline-flex h-8 w-full items-center gap-1 px-2 py-1 rounded-full bg-white enabled:hover:bg-slate-100 text-xs font-semibold text-slate-700 enabled:hover:text-emerald-700 transition-colors enabled:cursor-pointer disabled:cursor-default border border-slate-200/90 shadow-2xs sm:gap-1.5 sm:px-3"
        aria-label={updating ? "Обновляем магазин" : canOpen ? `${actionLabel} — ${displayText}` : displayText}
        title={displayText}
        disabled={isPending || isLoading || !canOpen}
        aria-busy={isPending || isLoading}
        aria-expanded={canOpen ? isOpen : undefined}
        aria-controls={isOpen ? dialogId : undefined}
        aria-haspopup={canOpen ? "dialog" : undefined}
      >
        <span className="flex size-5 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 group-enabled:group-hover:scale-105 transition-transform">
          <Store size={12} />
        </span>
        <span className="min-w-0 flex-1 truncate text-left">
          {updating ? `Обновляем магазин… ${waitSeconds} с` : displayText}
        </span>
        {stores.length > 1 && (
          <ChevronDown
            size={13}
            className={`text-slate-400 group-hover:text-emerald-600 transition-transform duration-200 ${
              isOpen ? "rotate-180" : ""
            }`}
          />
        )}
      </button>

      {/* Выпадающий список филиалов (эстетичный поповер) */}
      {isOpen && (
        <>
          {/* Полупрозрачный оверлей для мобильных */}
          <div
            className="fixed inset-0 z-40 bg-black/30 backdrop-blur-2xs sm:hidden animate-in fade-in-0 duration-150"
            onClick={() => setIsOpen(false)}
          />

          <div ref={dialogRef} id={dialogId} role="dialog" aria-modal="true" aria-labelledby={`${dialogId}-heading`} className="fixed inset-x-3 bottom-[calc(80px+var(--sab,0px))] z-50 flex max-h-[calc(100dvh-100px-var(--sab,0px))] min-h-0 w-auto flex-col rounded-2xl border border-slate-200/90 bg-white/98 p-4 shadow-2xl shadow-slate-900/15 animate-in fade-in-0 zoom-in-95 duration-150 sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-0 sm:top-full sm:mt-2 sm:max-h-[min(500px,calc(100dvh-64px))] sm:w-[380px]">
            {/* Шапка выпадающего списка */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <Store size={16} />
                </span>
                <div>
                  <h4 id={`${dialogId}-heading`} className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                    {singleStore ? "Информация о магазине" : "Филиалы магазина"}
                  </h4>
                  {!singleStore && <p className="text-xs text-slate-600">Ассортимент и цены выбранного магазина</p>}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
                aria-label="Закрыть"
              >
                <X size={16} />
              </button>
            </div>

            {/* Поиск по филиалам, если их больше 2 */}
            {stores.length > 2 && (
              <div className="pt-3 pb-1">
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    aria-label="Поиск филиала по названию или адресу"
                    placeholder="Поиск филиала по адресу..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-8 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                  />
                </div>
              </div>
            )}

            {/* Список адресов филиалов */}
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain py-2 pr-0.5 mt-1">
              {loadError ? (
                <div role="alert" className="space-y-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-800">
                  <p>Не удалось загрузить магазины. Попробуйте ещё раз.</p>
                  <button
                    type="button"
                    className="rounded-lg border border-rose-200 bg-white px-3 py-2 font-semibold"
                    onClick={() => {
                      retryFocusPending.current = true;
                      retry();
                    }}
                  >
                    Повторить загрузку
                  </button>
                </div>
              ) : isLoading && stores.length === 0 ? (
                <div aria-busy="true" className="min-h-16" />
              ) : filteredStores.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">Адреса не найдены</div>
              ) : (
                filteredStores.map((store) => {
                  const isCurrent = displayStore?.id === store.id;
                  const Row = singleStore ? "div" : "button";
                  return (
                    <Row
                      key={store.id}
                      {...(!singleStore && { type: "button" as const, onClick: () => handleSelectStore(store) })}
                      className={`group w-full p-3 text-left rounded-xl border transition-all wrap-anywhere ${singleStore ? "" : "cursor-pointer"} ${
                        isCurrent
                          ? "border-emerald-500 bg-emerald-50/60 shadow-2xs ring-1 ring-emerald-500/20"
                          : "border-slate-100 hover:border-slate-300 hover:bg-slate-50/80"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-sm text-slate-900 group-hover:text-emerald-700 transition-colors">
                              {store.name}
                            </span>
                            {isCurrent && (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-bold bg-emerald-700 text-white px-2 py-0.5 rounded-full shrink-0">
                                <Check size={10} />
                                Выбран
                              </span>
                            )}
                          </div>
                          <div className="flex items-start gap-1.5 text-xs text-slate-600">
                            <MapPin size={12} className="text-emerald-600 mt-0.5 shrink-0" />
                            <span className="leading-tight">{store.city}, {store.address}</span>
                          </div>
                          {(store.working_hours || workingHours) && (
                            <div className="flex items-center gap-1.5 text-xs text-slate-600">
                              <Clock size={11} className="shrink-0" />
                              <span>{store.working_hours || workingHours}</span>
                            </div>
                          )}
                          {store.phone && (
                            <div className="flex items-center gap-1.5 text-xs text-slate-600">
                              <Phone size={11} className="shrink-0" />
                              <span>{formatPhoneMask(store.phone)}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </Row>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
