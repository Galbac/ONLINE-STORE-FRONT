"use client";

import { useRef, useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { adminApiClient, getStoredAdminAccessToken } from "@/shared/api";
import { useVisibleRefresh } from "@/shared/lib/hooks";
import { safeLocalStorage } from "@/shared/lib/safe-storage";
import { useModalFocus } from "@/shared/lib/useModalFocus";
import { QueryResults } from "@/shared/ui/query-results";
import { LayoutDashboard, Menu, Pin, Search, Store, X } from "lucide-react";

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
  const rawPathname = usePathname();
  const pathname = rawPathname || "";
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [menuSearch, setMenuSearch] = useState("");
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
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const roleLabel = getAdminRoleLabel(currentUser, roles);
  const permissions = getEffectiveAdminPermissions(currentUser);

  // Close mobile menu upon navigation
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  // Grouped items with permission filter
  const visibleGroups = adminNavigationGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.hiddenInMenu && canAccessAdminItem(item, currentUser, permissions)),
    }))
    .filter((group) => group.items.length > 0);

  const term = isMobileMenuOpen ? menuSearch.trim().toLowerCase() : "";
  const menuGroups = term
    ? visibleGroups.map(group => ({
        ...group,
        items: group.items.filter(item => item.label.toLowerCase().includes(term) ||
          (item.href === ROUTES.ADMIN_DASHBOARD && "моя смена".includes(term))),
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

  const isDashboardActive = pathname === ROUTES.ADMIN_DASHBOARD;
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
          <Link key={href} href={href} prefetch={false} aria-label={href === ROUTES.ADMIN_DASHBOARD ? "Моя смена" : label}
            aria-current={activeNavigationItem?.href === href ? "page" : undefined}>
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
              <span className="bg-accent-primary text-white grid size-10 shrink-0 place-items-center rounded-xl shadow-xs group-hover:scale-105 transition-transform">
                <Store size={20} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-black text-slate-900 group-hover:text-emerald-700 transition-colors">
                  Админ-панель
                </span>
                <span className="text-slate-400 block truncate text-[11px] font-semibold">
                  {STORE_INFO.name}
                </span>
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

          <label className="mx-3 mt-3 flex min-h-11 items-center gap-2 rounded-xl bg-slate-100 px-3 text-slate-600 focus-within:ring-2 focus-within:ring-emerald-600 lg:hidden">
            <Search size={18} />
            <input
              type="search"
              placeholder="Найти раздел"
              aria-label="Найти раздел"
              value={menuSearch}
              onChange={event => setMenuSearch(event.target.value)}
              className="min-w-0 flex-1 bg-transparent text-base outline-none"
            />
          </label>
          <p className="px-4 pt-2 text-xs text-text-secondary lg:hidden" role="status">
            {pinned && extra?.href === pinned ? `Внизу закреплено «${extra.label}»` : "Закрепите нужный раздел внизу кнопкой с булавкой"}
          </p>
          {/* Grouped Sidebar Navigation с плавным внутренним скроллом */}
          <nav aria-label="Разделы админки" className="flex-1 w-full space-y-4 px-3 py-3 overflow-y-auto overscroll-contain">
            {!menuGroups.length && <p role="status" className="p-3 text-sm text-slate-600">Нет доступных разделов</p>}
            {menuGroups.map((group) => (
              <div key={group.id} className="w-full space-y-1">
                <div className="px-3 pt-1.5 pb-1 text-[10px] font-black uppercase tracking-wider text-slate-400">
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
                      onClick={() => setIsMobileMenuOpen(false)}
                      className={cn(
                        "flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl border px-3 text-sm lg:min-h-9 lg:text-xs font-bold transition-colors",
                        isActive
                          ? "border-emerald-200/80 bg-emerald-50 text-emerald-800 shadow-2xs"
                          : "border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                      )}
                      aria-current={isActive ? "page" : undefined}
                      href={item.href}
                    >
                      <Icon size={16} className={isActive ? "text-emerald-600" : "text-slate-400"} />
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
          {/* Desktop Header: всегда зафиксирован вверху со ссылкой на Дашборд */}
          <header className="border-border bg-white/95 backdrop-blur-md sticky top-0 z-20 border-b px-4 py-3 lg:px-6 shadow-2xs hidden lg:block">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {/* Всегда видимая кнопка Дашборд на десктопе */}
                <Link
                  prefetch={false}
                  href={ROUTES.ADMIN_DASHBOARD}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition shadow-2xs",
                    isDashboardActive
                      ? "border border-transparent bg-emerald-600 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 border border-slate-200/80",
                  )}
                  title="Перейти в дашборд"
                >
                  <LayoutDashboard size={14} className={isDashboardActive ? "text-white" : "text-emerald-600"} />
                  <span>Дашборд</span>
                </Link>

                <div className="h-4 w-px bg-slate-200" />

                <div className="min-w-0">
                  <p className="text-slate-400 text-[10px] font-bold uppercase tracking-wider">Сотрудник</p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2">
                    <span className="truncate text-xs sm:text-sm font-black text-slate-900">
                      {cleanUserName}
                    </span>
                    <span className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                      {roleLabel}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Link
                  prefetch={false}
                  href="/"
                  target="_blank"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition shadow-2xs"
                  title="Открыть витрину магазина"
                >
                  <Store size={14} className="text-emerald-600" />
                  <span>В магазин</span>
                </Link>
                {!isMobileScreen && <AdminPushControl key={currentUser.id} />}
                {canMonitorNewOrders && <AdminOrderSoundControl />}
                <AdminLogoutButton />
              </div>
            </div>
          </header>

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
