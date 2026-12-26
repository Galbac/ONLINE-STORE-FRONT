"use client";

import { useRealtime } from "./useRealtime";
import { safeSessionStorage } from "@/shared/lib/safe-storage";
import { useNavigationGuard } from "@/shared/lib/useUnsavedChanges";
import { useFieldFeedback } from "@/shared/lib/useFieldFeedback";
import React, { useState, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { ROUTES } from "@/shared/config";
import { useStoreBranch } from "@/entities/delivery";
import { useCartStore, emptyCartResponse, emptyCartSummaryResponse } from "@/entities/cart";
import { useFavoritesStore } from "@/entities/favorite";
import { getStoredAccessToken, getStoredRefreshToken } from "@/shared/ui";
import { watchLogout } from "@/shared/lib/auth-token/logout";
import { Toaster } from "sonner";
import { StoreSettingsProvider } from "@/entities/settings/model/StoreSettingsProvider";
import { PullToRefresh } from "@/shared/ui/pull-to-refresh";
import { QueryResults } from "@/shared/ui/query-results";
import { BottomNav } from "@/widgets/bottom-nav";
import { ScrollRestorationKeeper } from "@/shared/ui/scroll-keeper";
import { CartDrawer } from "@/widgets/cart-drawer";
import { CookieBanner } from "@/shared/ui/cookie-banner";
import { PwaInstallPrompt, PwaInstallModal, PwaFirstLaunchSetup } from "@/shared/ui/pwa-install";
import { OfflineIndicator } from "@/shared/ui/offline-indicator";
import { PushPermissionPrompt } from "@/shared/ui/push-permission-prompt";
import { Header } from "@/components/layout/Header";
import { NotificationSoundMonitor } from "@/widgets/notification-sound";

interface AppProvidersProps {
  children: React.ReactNode;
}

const legalDocumentPaths = ["/offer", "/privacy", "/personal-data-consent", "/cookies"] as const;
const legalDocumentReturnPathKey = "grocery-legal-document-return-path";

const isLegalDocumentPath = (pathname: string): boolean => {
  return legalDocumentPaths.includes(pathname as (typeof legalDocumentPaths)[number]);
};

export const AppProviders = ({ children }: AppProvidersProps) => {
  useFieldFeedback();
  useNavigationGuard();
  const selectedStoreId = useStoreBranch((state) => state.selectedStore?.id);
  const [mounted, setMounted] = useState(false);
  const pathname = usePathname();
  const isAdminRoute = pathname === "/admin" || pathname.startsWith("/admin/");
  const isInstallRoute = pathname === "/install" || pathname === "/install/app";
  useRealtime(isAdminRoute, isInstallRoute || pathname === "/admin/login");
  const hasCatalogFilters =
    pathname === "/search" || pathname === "/catalog" || pathname.startsWith("/catalog/");
  const previousPathnameRef = useRef(pathname);
  const previousHrefRef = useRef(
    typeof window === "undefined" ? pathname : `${window.location.pathname}${window.location.search}`,
  );
  const isAccountRoute =
    pathname === "/login" ||
    pathname === "/register" ||
    pathname.startsWith("/register/") ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password";
  const isAuthRoute =
    isAccountRoute ||
    pathname === "/personal-data-consent" ||
    pathname === "/privacy" ||
    pathname === "/offer" ||
    pathname === "/cookies";
  const showStoreHeader =
    !pathname?.startsWith("/admin");

  useEffect(() => {
    setMounted(true);
    return watchLogout();
  }, []);

  useEffect(() => {
    if (isLegalDocumentPath(pathname)) {
      if (!isLegalDocumentPath(previousPathnameRef.current)) {
        safeSessionStorage.setItem(legalDocumentReturnPathKey, previousHrefRef.current);
      } else if (!safeSessionStorage.getItem(legalDocumentReturnPathKey)) {
        try {
          const referrer = new URL(document.referrer);
          if (referrer.origin === window.location.origin && !isLegalDocumentPath(referrer.pathname)) {
            safeSessionStorage.setItem(
              legalDocumentReturnPathKey,
              `${referrer.pathname}${referrer.search}`,
            );
          }
        } catch {
          // A directly opened document falls back to the home page.
        }
      }
    } else {
      safeSessionStorage.removeItem(legalDocumentReturnPathKey);
    }

    previousPathnameRef.current = pathname;
    previousHrefRef.current = `${window.location.pathname}${window.location.search}`;
  }, [pathname]);

  useEffect(() => {
    if (!mounted || isAdminRoute || isInstallRoute || isAuthRoute) return;
    useCartStore.setState({ cart: emptyCartResponse, summary: emptyCartSummaryResponse, pendingAction: null, isLoading: false, errorMessage: null });
    useFavoritesStore.setState({ items: [], pendingProductId: null, isLoading: false, isClearing: false, isAddingAllToCart: false, errorMessage: null });
    if (getStoredAccessToken() || getStoredRefreshToken()) {
      // These pages load and publish their own data on mount and store changes.
      const path = window.location.pathname;
      if (path !== ROUTES.CART && path !== ROUTES.CHECKOUT) {
        void useCartStore.getState().fetchCart();
      }
      if (path !== ROUTES.FAVORITES && path !== "/favorites") {
        void useFavoritesStore.getState().fetchFavorites();
      }
    }
  }, [mounted, selectedStoreId, isAdminRoute, isInstallRoute, isAuthRoute]);

  if (isInstallRoute) return <>{children}<PwaFirstLaunchSetup /></>;

  return (
    <StoreSettingsProvider>
      {!isAdminRoute && <PwaFirstLaunchSetup />}
      {showStoreHeader && <Header hideSearchOnMobile={isAccountRoute || pathname === "/feedback"} />}
      {!isAuthRoute && !isAdminRoute && <PushPermissionPrompt />}
      {isAdminRoute ? children : (
        <PullToRefresh>
          {hasCatalogFilters ? <QueryResults>{children}</QueryResults> : children}
        </PullToRefresh>
      )}
      {!isAuthRoute && (
        <>
          <Toaster richColors position="top-center" closeButton />
          {!isAdminRoute && <BottomNav />}
          <ScrollRestorationKeeper />
          {!isAdminRoute && <CartDrawer />}
          <CookieBanner isAdmin={isAdminRoute} />
          {!isAdminRoute && <NotificationSoundMonitor />}
          {mounted && (
            <>
              {!isAdminRoute && <PwaInstallPrompt />}
              {!isAdminRoute && <PwaInstallModal />}
              <OfflineIndicator />
            </>
          )}
        </>
      )}
    </StoreSettingsProvider>
  );
};

export default AppProviders;
