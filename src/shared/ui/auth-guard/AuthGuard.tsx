"use client";

import { safeLocalStorage, safeSessionStorage } from "@/shared/lib/safe-storage";
import { type ReactNode, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ApiError, clearBrowserAuth, ensureAccessToken, storeBrowserAuthTokens } from "@/shared/api/client";
import { ROUTES } from "@/shared/config";
import { isAccessTokenValid } from "@/shared/lib/auth-token";

interface AuthGuardProps {
  children: ReactNode;
  fallback?: ReactNode;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  remember?: boolean;
}

export const getLoginRedirectHref = (pathname: string): string => {
  return `${ROUTES.LOGIN}?mode=form&next=${encodeURIComponent(pathname)}`;
};

export const getStoredAccessToken = (): string | null => {
  if (typeof window === "undefined") {
    return null;
  }

  const accessToken =
    safeLocalStorage.getItem("access_token") ??
    safeSessionStorage.getItem("access_token") ??
    getCookieValue("access_token");

  if (!accessToken) {
    return null;
  }

  if (!isAccessTokenValid(accessToken)) {
    return null;
  }

  return accessToken;
};

export const getStoredRefreshToken = (): string | null => {
  if (typeof window === "undefined") {
    return null;
  }

  return (
    safeLocalStorage.getItem("refresh_token") ??
    safeSessionStorage.getItem("refresh_token") ??
    getCookieValue("refresh_token") ??
    (getCookieValue("grocery_session") ? "__cookie__" : null)
  );
};

export const clearStoredAuth = clearBrowserAuth;

export const storeAuthTokens = storeBrowserAuthTokens;

const getCookieValue = (name: string): string | null => {
  const cookie = document.cookie
    .split("; ")
    .find((item) => item.startsWith(`${encodeURIComponent(name)}=`));

  if (!cookie) {
    return null;
  }

  const [, value] = cookie.split("=");

  return value ? decodeURIComponent(value) : null;
};

export const AuthGuard = ({ children, fallback = null }: AuthGuardProps) => {
  const pathname = usePathname();
  const router = useRouter();
  const [connectionError, setConnectionError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [isAllowed, setIsAllowed] = useState(false);

  useEffect(() => {
    let isCancelled = false;

    const login = () => {
      const path = pathname || ROUTES.PROFILE;
      const hasNotice = path === ROUTES.PROFILE_NOTIFICATIONS || path.startsWith(ROUTES.PROFILE_ORDERS + "/");
      const params = new URLSearchParams(window.location.search);
      if (path === ROUTES.FEEDBACK && params.get("history") === "1" && !params.has("ticket")) {
        router.replace(getLoginRedirectHref(ROUTES.FEEDBACK_HISTORY));
        return;
      }
      const field = path === ROUTES.FEEDBACK
        ? params.has("ticket") ? "ticket" : "order_id"
        : hasNotice ? "notice" : path === ROUTES.CART ? "coupon" : null;
      const id = field && params.get(field);
      const receipt = field === "order_id" && params.get("topic") === "receipt" ? "&topic=receipt" : "";
      const next = id && /^[1-9][0-9]*$/.test(id) ? path + "?" + field + "=" + id + receipt : path;
      router.replace(getLoginRedirectHref(next));
    };
    const checkAuthOrRefresh = async () => {
      try {
        const token = await ensureAccessToken();
        if (isCancelled) return;
        if (!token) return login();
        setIsAllowed(true);
        setConnectionError(false);
      } catch (error) {
        if (isCancelled) return;
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          clearStoredAuth();
          login();
        } else {
          setConnectionError(true);
        }
      }
    };

    void checkAuthOrRefresh();

    return () => {
      isCancelled = true;
    };
  }, [pathname, router, retry]);

  if (connectionError && !isAllowed)
    return (
      <div className="mx-auto my-10 max-w-lg rounded-2xl border bg-white p-6">
        <p>Сервер временно недоступен. Ваш вход сохранён.</p>
        <button
          type="button"
          className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 text-white"
          onClick={() => setRetry((value) => value + 1)}
        >
          Повторить
        </button>
      </div>
    );
  return isAllowed ? children : fallback;
};

interface GuestGuardProps {
  children: ReactNode;
}

export const GuestGuard = ({ children }: GuestGuardProps) => {
  const router = useRouter();
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  useEffect(() => {
    const accessToken = getStoredAccessToken();

    if (accessToken) {
      setIsLoggedIn(true);
      router.replace(ROUTES.HOME);
    }
  }, [router]);

  if (isLoggedIn) {
    return null;
  }

  return <>{children}</>;
};
