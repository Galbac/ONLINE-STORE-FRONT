"use client";

import { storefrontOrigin } from "@/shared/config/adminApp";
import { useRef, useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { adminApiClient, getStoredAdminAccessToken } from "@/shared/api";
import { useIsHydrated, useVisibleRefresh } from "@/shared/lib/hooks";
import { safeLocalStorage } from "@/shared/lib/safe-storage";
import { LinkProgress } from "@/shared/ui/LinkProgress";
import { useModalFocus } from "@/shared/lib/useModalFocus";
import { CookieBanner } from "@/shared/ui/cookie-banner";
import { QueryResults } from "@/shared/ui/query-results";
import { ChevronRight, Menu, Pin, Search, Store, X } from "lucide-react";

import type { AdminMeResponse, AdminRoleResponse } from "@/entities/admin-auth";
import { AdminOrderSoundControl, AdminOrderSoundMonitor } from "@/widgets/admin-order-sound";
import { AdminPushControl } from "./AdminPushControl";
import { AdminLogoutButton } from "@/features/logout-admin";
import { cn, ROUTES, STORE_INFO } from "@/shared/config";
import { adminNavigationGroups, adminNavigationItems } from "../config/navigation";
import {
  canAccessAdminItem,
  getAdminRoleLabel,
  getEffectiveAdminPermissions,
} from "../lib/permissions";

const menuKeywords: Record<string, string> = {
  [ROUTES.ADMIN_DASHBOARD]: "моя смена аналитика отчёты отчеты выручка",
  [ROUTES.ADMIN_NOTIFICATIONS]: "рассылка push пуш поздравления",
  [ROUTES.ADMIN_ORDERS_ASSEMBLY]: "собрать комплектовщик",
  [ROUTES.ADMIN_ORDERS_COURIER]: "маршрут доставка заказов",
  [ROUTES.ADMIN_PRODUCTS]: "каталог остатки склад цены",
  [ROUTES.ADMIN_FEEDBACK]: "обращения чат",
  [ROUTES.ADMIN_STAFF]: "права роли",
};

const countKeys: Record<string, string> = {
  [ROUTES.ADMIN_PRODUCTS]: "products",
  [ROUTES.ADMIN_CATEGORIES]: "categories",
  [ROUTES.ADMIN_PROMO_CODES]: "promo_codes",
  [ROUTES.ADMIN_BANNERS]: "banners",
  [ROUTES.ADMIN_UPLOADS]: "uploads",
  [ROUTES.ADMIN_USERS]: "users",
  [ROUTES.ADMIN_STAFF]: "staff",
  [ROUTES.ADMIN_FEEDBACK]: "feedback",
};

function useNavigationCounts(enabled: boolean) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const revision = useRef(0);

  async function refresh(signal: AbortSignal) {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    const request = ++revision.current;
    const data = await adminApiClient.get<Record<string, number>>("/api/admin/navigation-counts", undefined,
      { Authorization: `Bearer ${token}` }, signal);
    if (!signal.aborted && request === revision.current && token === getStoredAdminAccessToken()) setCounts(data);
  }

  useVisibleRefresh(refresh, enabled, 30_000);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const update = () => void refresh(controller.signal).catch(() => undefined);
    update();
    window.addEventListener("admin:counts-updated", update);
    return () => {
      controller.abort();
      window.removeEventListener("admin:counts-updated", update);
    };
  }, [enabled]);
  return counts;
}

function NavigationCount({ href, count }: { href: string; count: number | undefined }) {
  if (!count) return null;
  const feedback = href === ROUTES.ADMIN_FEEDBACK;
  return (
    <span className={cn("ml-auto inline-flex min-w-5 shrink-0 justify-center rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums",
      feedback ? "bg-rose-600 text-white" : "bg-slate-100 text-slate-600")}>
      <span className="sr-only">{feedback ? "Новых обращений " : "Всего "}</span>{count.toLocaleString("ru-RU")}
    </span>
  );
}

interface AdminShellProps {
  children: React.ReactNode;
  currentUser: AdminMeResponse;
  roles: AdminRoleResponse[];
}

const getActiveAdminNavigationItem = (
  items: typeof adminNavigationItems,
  pathname: string,
) => {
  // 1. Exact match takes highest priority
  const exact = items.find((item) => item.href === pathname);
  if (exact) return exact;

  // 2. Longest matching prefix for subroutes (e.g., /admin/orders/assembly vs /admin/orders)
  const matches = items.filter(
    (item) => item.href !== ROUTES.ADMIN_DASHBOARD && (pathname || "").startsWith(`${item.href}/`),
  );

  if (matches.length === 0) return null;

  return matches.sort((a, b) => b.href.length - a.href.length)[0];
};

export const AdminShell = ({ children, currentUser, roles }: AdminShellProps) => {
  const hydrated = useIsHydrated();
  const rawPathname = usePathname();
  const pathname = rawPathname || "";
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [menuSearch, setMenuSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLElement>(null);
  const [isMobileScreen, setIsMobileScreen] = useState(false);
  const navigationRef = useModalFocus<HTMLDivElement>(isMobileScreen && isMobileMenuOpen, () => {
    const panel = navigationRef.current?.querySelector<HTMLDetailsElement>("details[data-push-panel][open]");
    if (panel) {
      panel.open = false;
      panel.querySelector("summary")?.focus({ preventScroll: true });
      return;
    }
    setIsMobileMenuOpen(false);
  });
  useEffect(() => {
    const query = window.matchMedia("(max-width: 1023px)");
    const update = () => {
      setIsMobileScreen(query.matches);
      if (!query.matches) setIsMobileMenuOpen(false);
      setMenuSearch("");
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const roleLabel = getAdminRoleLabel(currentUser, roles);
  const permissions = getEffectiveAdminPermissions(currentUser);

  useEffect(() => {
    setIsMobileMenuOpen(false);
    setMenuSearch("");
  }, [pathname]);

  useEffect(() => {
    if (isMobileScreen) return;
    function focusSearch(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.code !== "KeyK" || event.altKey || event.defaultPrevented) return;
      if (document.querySelector('[aria-modal="true"], dialog[open]')) return;
      event.preventDefault();
      searchRef.current?.select();
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, [isMobileScreen]);

  // Grouped items with permission filter
  const visibleGroups = adminNavigationGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.hiddenInMenu && canAccessAdminItem(item, currentUser, permissions)),
    }))
    .filter((group) => group.items.length > 0);

  const term = menuSearch.trim().toLowerCase();
  const menuGroups = term
    ? visibleGroups.map(group => ({
        ...group,
        items: group.items.filter(item => item.label.toLowerCase().includes(term) ||
          menuKeywords[item.href]?.includes(term)),
      })).filter(group => group.items.length > 0)
    : visibleGroups;
  const availableItems = visibleGroups.flatMap(group => group.items);
  const pinKey = "admin.shortcut." + currentUser.id;
  const [pinned, setPinned] = useState<string | null>(null);
  useEffect(() => { setPinned(safeLocalStorage.getItem(pinKey)); }, [pinKey]);
  const shortcuts = [
    ROUTES.ADMIN_DASHBOARD, ROUTES.ADMIN_ORDERS, ROUTES.ADMIN_PRODUCTS,
    ROUTES.ADMIN_ORDERS_ASSEMBLY, ROUTES.ADMIN_ORDERS_COURIER, ROUTES.ADMIN_CATEGORIES,
  ].flatMap(href => availableItems.filter(item => item.href === href)).slice(0, 3);
  const extra = availableItems.find(item => item.href === pinned && !shortcuts.includes(item))
    ?? availableItems.find(item => !shortcuts.includes(item));
  const tabs = extra ? [...shortcuts, extra] : shortcuts;

  const counts = useNavigationCounts(visibleGroups.some(group => group.items.some(item => countKeys[item.href])));
  const activeNavigationItem = getActiveAdminNavigationItem(adminNavigationItems, pathname);
  const currentNavigationItem = activeNavigationItem;
  const createPermissions: Record<string, string> = {
    [ROUTES.ADMIN_PRODUCT_CREATE]: "admin:products:create",
    [ROUTES.ADMIN_DISCOUNT_CREATE]: "admin:discounts:create",
    [ROUTES.ADMIN_PROMO_CODE_CREATE]: "admin:promo_codes:create",
    [ROUTES.ADMIN_STAFF_CREATE]: "admin:staff:create",
  };
  const routePermission = /^\/admin\/orders\/\d+\/print$/.test(pathname)
    ? "admin:orders:print"
    : createPermissions[pathname];
  const canAccessCurrentRoute = currentNavigationItem
    ? canAccessAdminItem(
        routePermission
          ? { ...currentNavigationItem, requiredPermissions: [routePermission] }
          : currentNavigationItem,
        currentUser,
        permissions,
      )
    : true;

  // Format user name cleanly
  const cleanUserName = (() => {
    if (!currentUser.name) return "Сотрудник";
    const words = currentUser.name.trim().split(/\s+/);
    return Array.from(new Set(words)).join(" ");
  })();

  const activeGroup = visibleGroups.find(group => group.items.some(item => item.href === activeNavigationItem?.href));
  const orderNavigationItem = adminNavigationItems.find((item) => item.href === ROUTES.ADMIN_ORDERS);
  const notificationNavigationItem = adminNavigationItems.find(
    (item) => item.href === ROUTES.ADMIN_NOTIFICATIONS,
  );
  const canMonitorNewOrders = Boolean(
    orderNavigationItem &&
      notificationNavigationItem &&
      canAccessAdminItem(orderNavigationItem, currentUser, permissions) &&
      canAccessAdminItem(notificationNavigationItem, currentUser, permissions),
  );

  return (
    <div data-no-mobile-nav className="admin-workspace bg-bg-secondary text-text-primary min-h-screen">
      {canMonitorNewOrders ? <AdminOrderSoundMonitor /> : null}
      <nav className="shift-tabs lg:hidden print:hidden" aria-label="Быстрый доступ">
        {tabs.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} prefetch={false} className="relative" aria-label={href === ROUTES.ADMIN_DASHBOARD ? "Моя смена" : label}
            aria-current={activeNavigationItem?.href === href ? "page" : undefined}>
            <LinkProgress recoverTo={href} />
            <Icon size={22} />
            <span>{href === ROUTES.ADMIN_DASHBOARD ? "Смена" : label}</span>
          </Link>
        ))}
        <button type="button" onClick={() => { setMenuSearch(""); setIsMobileMenuOpen(true); }}
          aria-label="Открыть меню навигации" aria-expanded={isMobileMenuOpen}
          aria-controls="admin-navigation-panel"
          aria-current={!tabs.some(item => item.href === activeNavigationItem?.href) ? "page" : undefined}>
          <Menu size={22} />Меню
        </button>
      </nav>
      {/* Mobile Drawer Overlay */}
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-xs lg:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      <div className="lg:flex lg:min-h-screen">
        {/* Desktop & Mobile Sidebar (на десктопе всегда зафиксирован sticky top-0 h-screen, на мобилках выезжает по кнопке) */}
        <div
          ref={navigationRef}
          id="admin-navigation-panel"
          inert={isMobileScreen && !isMobileMenuOpen}
          role={isMobileScreen && isMobileMenuOpen ? "dialog" : "complementary"}
          aria-hidden={isMobileScreen && !isMobileMenuOpen ? true : undefined}
          aria-modal={isMobileScreen && isMobileMenuOpen ? true : undefined}
          aria-label="Навигация админки"
          className={cn(
            "border-border bg-white border-r flex flex-col z-50 transition-transform duration-200 ease-in-out",
            // Desktop: Permanently fixed on the left
            "lg:translate-x-0 lg:w-[270px] lg:shrink-0 lg:sticky lg:top-0 lg:h-screen lg:self-start lg:z-30",
            // Mobile: Slide-over drawer
            "fixed bottom-0 left-0 w-full max-lg:h-[90dvh] max-lg:rounded-t-3xl max-lg:overflow-clip shadow-2xl lg:shadow-none",
            isMobileMenuOpen ? "translate-x-0" : "max-lg:translate-y-full max-lg:invisible",
          )}
        >
          {/* Sidebar Header */}
          <div className="border-border flex items-center justify-between gap-3 border-b px-4 py-4 lg:px-5 shrink-0 bg-white">
            <Link
              prefetch={false}
              className="flex min-w-0 items-center gap-3 group"
              href={tabs[0]?.href ?? ROUTES.ADMIN_DASHBOARD}
              onClick={() => setIsMobileMenuOpen(false)}
            >
              <Image src="/brand-emblem.png?v=20270101" alt="" width={40} height={40}
                className="size-10 shrink-0 rounded-[9px] object-contain transition-transform group-hover:scale-105" />
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-xl font-extrabold tracking-tight">{STORE_INFO.name}</span>
                <span className="block text-xs font-medium text-text-muted">Админ-панель</span>
              </span>
            </Link>

            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(false)}
              className="flex size-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700 lg:hidden cursor-pointer"
              aria-label="Закрыть меню"
            >
              <X size={18} />
            </button>
          </div>

          <label className="mx-3 mt-3 flex min-h-11 items-center gap-2 rounded-xl bg-slate-100 px-3 text-slate-600 focus-within:ring-2 focus-within:ring-accent-primary lg:min-h-10">
            <Search size={18} />
            <input
              type="search"
              ref={searchRef}
              placeholder="Найти раздел"
              aria-keyshortcuts="Control+k Meta+k"
              onKeyDown={event => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter" && term) {
                  event.preventDefault();
                  menuRef.current?.querySelector<HTMLAnchorElement>("a")?.click();
                }
                if (event.key === "Escape" && !isMobileScreen) {
                  event.preventDefault();
                  if (menuSearch) setMenuSearch("");
                  else event.currentTarget.blur();
                }
              }}
              aria-label="Найти раздел"
              value={menuSearch}
              onChange={event => {
                setMenuSearch(event.target.value);
                menuRef.current?.scrollTo(0, 0);
              }}
              className="min-w-0 flex-1 bg-transparent text-base outline-none lg:text-sm"
            />
            {!term && <kbd className="hidden rounded-md bg-white px-1.5 py-1 text-xs font-semibold lg:block">⌘/Ctrl K</kbd>}
          </label>
          <p className="px-4 pt-2 text-xs text-text-secondary lg:hidden" role="status">
            {pinned && extra?.href === pinned ? `Внизу закреплено «${extra.label}»` : "Закрепите нужный раздел внизу кнопкой с булавкой"}
          </p>
          {/* Grouped Sidebar Navigation с плавным внутренним скроллом */}
          <nav ref={menuRef} aria-label="Разделы админки" className="flex-1 w-full space-y-4 px-3 py-3 overflow-y-auto overscroll-contain">
            {!menuGroups.length && <p role="status" className="p-3 text-sm text-slate-600">Нет доступных разделов</p>}
            {menuGroups.map((group) => (
              <div key={group.id} className="w-full space-y-1">
                <div className="px-3 pt-1.5 pb-1 text-[11px] font-bold uppercase tracking-wider text-text-muted">
                  {group.title}
                </div>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const countKey = countKeys[item.href];
                  const isActive = activeNavigationItem?.href === item.href;

                  return (
                    <div key={item.href} className="flex items-center gap-1">
                    <Link
                      prefetch={false}
                      onClick={() => {
                        if (item.href === pathname) {
                          setIsMobileMenuOpen(false);
                          setMenuSearch("");
                        }
                      }}
                      className={cn(
                        "relative flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl border px-3 text-sm lg:min-h-10 font-semibold transition-colors",
                        isActive
                          ? "border-transparent bg-accent-light text-accent-hover"
                          : "border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                      )}
                      aria-current={isActive ? "page" : undefined}
                      href={item.href}
                    >
                      <LinkProgress recoverTo={item.href} />
                      <Icon size={18} className={isActive ? "text-accent-primary" : "text-text-muted"} />
                      <span className="truncate">{item.href === ROUTES.ADMIN_DASHBOARD && isMobileScreen ? "Моя смена" : item.label}</span>
                      {countKey && <NavigationCount href={item.href} count={counts[countKey]} />}
                    </Link>
                    {!shortcuts.includes(item) && (
                      <button type="button" aria-label={`Закрепить внизу: ${item.label}`}
                        className="grid size-11 place-items-center text-slate-500 aria-pressed:text-accent-primary lg:hidden"
                        aria-pressed={pinned === item.href}
                        onClick={() => {
                          if (pinned === item.href) {
                            setPinned(null);
                            safeLocalStorage.removeItem(pinKey);
                          } else {
                            setPinned(item.href);
                            safeLocalStorage.setItem(pinKey, item.href);
                          }
                        }}>
                        <Pin size={18} fill={pinned === item.href ? "currentColor" : "none"} />
                      </button>
                    )}
                    </div>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="relative flex items-center justify-between gap-2 border-t border-slate-200 p-3 pb-[calc(var(--sab)+0.75rem)] lg:hidden">
            <span className="truncate text-sm font-semibold text-slate-600">{roleLabel}</span>
            {isMobileScreen && <AdminPushControl key={currentUser.id} />}
            {canMonitorNewOrders && <AdminOrderSoundControl />}
            <AdminLogoutButton className="min-h-11 shrink-0" />
          </div>
        </div>

        {/* Right Main Content Area */}
        <div className="min-w-0 flex-1 flex flex-col">
          <header className="sticky top-0 z-20 hidden border-b border-border bg-white/95 px-6 py-3 backdrop-blur-md lg:block">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2 text-sm text-text-muted">
                {activeGroup && <><span className="hidden xl:inline">{activeGroup.title}</span><ChevronRight size={16} className="hidden xl:block" /></>}
                <span className="truncate font-bold text-text-primary">{activeNavigationItem?.label}</span>
              </div>
              <div className="flex min-w-0 items-center gap-2">
                <div className="mr-2 flex min-w-0 items-center gap-2">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-light font-bold text-accent-hover" aria-hidden>
                    {cleanUserName.charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 max-w-48">
                    <p className="truncate text-sm font-bold">{cleanUserName}</p>
                    {cleanUserName.toLowerCase() !== roleLabel.toLowerCase() && <p className="truncate text-xs text-text-muted">{roleLabel}</p>}
                  </div>
                </div>
                <Link
                  prefetch={false}
                  href={hydrated ? storefrontOrigin(window.location.origin) : "/"}
                  target="_blank"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition shadow-2xs"
                  title="Открыть витрину магазина"
                >
                  <Store size={14} className="text-emerald-600" />
                  <span className="max-xl:sr-only">В магазин</span>
                </Link>
                {!isMobileScreen && <AdminPushControl key={currentUser.id} />}
                {canMonitorNewOrders && <AdminOrderSoundControl />}
                <AdminLogoutButton />
              </div>
            </div>
          </header>

          <div className="px-4 py-3 pt-[calc(var(--sat)+.75rem)] empty:hidden lg:pb-0 print:hidden">
            <CookieBanner isAdmin />
          </div>
          <main className="min-w-0 flex-1 overflow-x-clip px-4 pt-[calc(var(--sat)+1.25rem)] pb-[calc(var(--sab)+6.5rem)] sm:px-4 lg:px-6 lg:py-7">
            {canAccessCurrentRoute ? <QueryResults>{children}</QueryResults> : <AdminAccessDenied />}
          </main>
        </div>
      </div>
    </div>
  );
};

const AdminAccessDenied = () => {
  return (
    <section className="border-border bg-bg-primary shadow-soft rounded-lg border p-5 sm:p-6">
      <h1 className="text-text-primary text-2xl font-bold">Недостаточно прав</h1>
      <p className="text-text-secondary mt-3 leading-7">
        У текущего сотрудника нет доступа к этому разделу.
      </p>
    </section>
  );
};
