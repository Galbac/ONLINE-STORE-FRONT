import { safeLocalStorage, safeSessionStorage } from "../lib/safe-storage";
import { assertSameAccessTokenOwner, isAccessTokenValid } from "../lib/auth-token";
import { isGuestAccessiblePath } from "../lib/auth-token/guestPages";
import { notifyLogout } from "../lib/auth-token/logout";
import { isMobileUserAgent } from "../lib/device/isMobileUserAgent";
import { localizeErrorMessage } from "../lib/format/localize-error";
import { API_BASE_URL, API_ENDPOINTS } from "./endpoints";

interface ApiClientConfig {
  baseUrl: string;
}

const DEFAULT_API_TIMEOUT_MS = 10000;
const UPLOAD_API_TIMEOUT_MS = 60000;
let ongoingRefreshPromise: Promise<TokenPairResponse | null> | null = null;
let loginRedirectPending = false;
export const isLoginRedirectPending = (): boolean => loginRedirectPending;
const AUTH_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

interface StoredRefreshToken {
  remember: boolean;
  token: string;
}

const getBrowserAuthHeaders = (): HeadersInit => {
  if (typeof window === "undefined") {
    return {};
  }

  const accessToken =
    safeLocalStorage.getItem("access_token") ??
    safeSessionStorage.getItem("access_token") ??
    getBrowserCookieValue("access_token");

  const storeId = getBrowserCookieValue("current_store_id");
  return {
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    ...(storeId && /^[1-9]\d*$/.test(storeId) ? { "X-Store-ID": storeId } : {}),
  };
};

const getBrowserCookieValue = (name: string): string | null => {
  const cookie = document.cookie
    .split("; ")
    .find((item) => item.startsWith(`${encodeURIComponent(name)}=`));

  if (!cookie) {
    return null;
  }

  const [, value] = cookie.split("=");

  return value ? decodeURIComponent(value) : null;
};

const getStoredRefreshToken = (): StoredRefreshToken | null => {
  if (typeof window === "undefined") {
    return null;
  }

  const token =
    safeLocalStorage.getItem("refresh_token") ??
    safeSessionStorage.getItem("refresh_token") ??
    getBrowserCookieValue("refresh_token") ??
    (getBrowserCookieValue("grocery_session") ? "__cookie__" : null);

  return token ? { remember: getBrowserCookieValue("grocery_remember") !== "0", token } : null;
};

export const storeBrowserAuthTokens = ({
  accessToken,
  remember = true,
}: {
  accessToken: string;
  refreshToken: string;
  remember?: boolean;
}): void => {
  if (typeof window === "undefined") {
    return;
  }

  const cookieMaxAge = `${remember ? `; max-age=${AUTH_COOKIE_MAX_AGE_SECONDS}` : ""}${window.location.protocol === "https:" ? "; secure" : ""}`;

  const target = remember ? safeLocalStorage : safeSessionStorage;
  target.removeItem("access_token");
  target.setItem("access_token", accessToken);
  (remember ? safeSessionStorage : safeLocalStorage).removeItem("access_token");
  safeLocalStorage.removeItem("refresh_token");
  safeSessionStorage.removeItem("refresh_token");

  document.cookie = `grocery_remember=${remember ? "1" : "0"}; path=/; samesite=lax${cookieMaxAge}`;
  document.cookie = `access_token=${encodeURIComponent(accessToken)}; path=/; samesite=lax${cookieMaxAge}`;
  document.cookie = "refresh_token=; path=/; max-age=0; samesite=lax";
  window.dispatchEvent(new Event("grocery-auth-changed"));
};

export const clearBrowserAuth = (): void => {
  if (typeof window === "undefined") {
    return;
  }

  safeLocalStorage.removeItem("access_token");
  safeLocalStorage.removeItem("refresh_token");
  safeSessionStorage.removeItem("access_token");
  safeSessionStorage.removeItem("refresh_token");
  document.cookie = "access_token=; path=/; max-age=0; samesite=lax";
  document.cookie = "refresh_token=; path=/; max-age=0; samesite=lax";
  document.cookie = "grocery_session=; path=/; max-age=0; samesite=lax";
  document.cookie = "grocery_remember=; path=/; max-age=0; samesite=lax";
  notifyLogout("customer");
  window.dispatchEvent(new Event("grocery-auth-changed"));
};

export const redirectToLogin = (): void => {
  if (typeof window === "undefined" || loginRedirectPending) {
    return;
  }

  loginRedirectPending = true;
  const nextPath = `${window.location.pathname}${window.location.search}`;
  window.location.assign(`/login?mode=form&next=${encodeURIComponent(nextPath)}`);
};

interface TokenPairResponse {
  access_token: string;
  refresh_token: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly statusText: string;
  readonly data: any;

  constructor(status: number, statusText: string, data?: any) {
    const first = Array.isArray(data?.detail) ? data.detail[0] : undefined;
    const detailMessage = [data?.detail, data?.message, first?.msg, first?.message].find(
      (value) => typeof value === "string" && value.trim(),
    );
    super(detailMessage || `Ошибка запроса (${status})`);
    if (typeof window !== "undefined" && Array.isArray(data?.detail)) {
      window.dispatchEvent(new CustomEvent("grocery:invalid-fields", { detail: data.detail }));
    }
    this.name = "ApiError";
    this.status = status;
    this.statusText = statusText;
    this.data = data;
  }
}

export const extractErrorMessage = (
  error: unknown,
  fallback: string = "Произошла ошибка",
): string => {
  let raw: string = fallback;
  if (error instanceof ApiError) {
    if (error.message && !error.message.startsWith("Ошибка запроса (")) {
      raw = error.message;
    }
  } else if (typeof (error as any)?.response?.data?.detail === "string") {
    raw = (error as any).response.data.detail;
  } else if (typeof (error as any)?.message === "string") {
    raw = (error as any).message;
  }
  return localizeErrorMessage(raw);
};

export const isApiErrorStatus = (error: unknown, status: number): boolean => {
  return error instanceof ApiError && error.status === status;
};

class ApiClient {
  private readonly baseUrl: string;

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, "");
  }

  async get<TResponse>(
    url: string,
    params?: Record<string, string | number | boolean | null | undefined>,
    headers?: HeadersInit,
    options?: Pick<RequestInit, "cache" | "signal">,
  ): Promise<TResponse> {
    const requestUrl = this.createRequestUrl(url);
    const requestHeaders = {
      Accept: "application/json",
      ...this.headersToRecord(getBrowserAuthHeaders()),
      ...this.headersToRecord(headers),
    };
    const timeout = AbortSignal.timeout(DEFAULT_API_TIMEOUT_MS);
    const requestConfig: RequestInit = {
      headers: requestHeaders,
      signal: options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
    };

    Object.entries(params ?? {}).forEach(([key, value]) => {
      if (value !== null && value !== undefined) {
        requestUrl.searchParams.set(key, String(value));
      }
    });

    if (this.hasAuthorizationHeader(requestHeaders)) {
      requestConfig.cache = "no-store";
    } else {
      requestConfig.cache = options?.cache ?? "no-store";
    }

    const response = await this.fetchWithAuth(requestUrl, requestConfig, options?.signal);

    if (!response.ok) {
      let errData: any = null;
      try {
        errData = await response.json();
      } catch (_) {}
      throw new ApiError(response.status, response.statusText, errData);
    }

    if (response.status === 204) return undefined as TResponse;
    return (await response.json()) as TResponse;
  }

  async post<TRequest, TResponse>(
    url: string,
    data?: TRequest,
    headers?: HeadersInit,
    signal?: AbortSignal,
    options?: Pick<RequestInit, "keepalive">,
  ): Promise<TResponse> {
    const config: RequestInit = {
      method: "POST",
      ...(options?.keepalive && { keepalive: true }),
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...getBrowserAuthHeaders(),
        ...headers,
      },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(DEFAULT_API_TIMEOUT_MS)]) : AbortSignal.timeout(DEFAULT_API_TIMEOUT_MS),
    };

    if (data !== undefined) {
      config.body = JSON.stringify(data);
    }

    const response = await this.fetchWithAuth(this.getRequestEndpoint(url), config);

    if (!response.ok) {
      let errData: any = null;
      try {
        errData = await response.json();
      } catch (_) {}
      throw new ApiError(response.status, response.statusText, errData);
    }

    if (response.status === 204) return undefined as TResponse;
    return (await response.json()) as TResponse;
  }

  async postForm<TResponse>(
    url: string,
    data: FormData,
    headers?: HeadersInit,
  ): Promise<TResponse> {
    const response = await this.fetchWithAuth(`${this.baseUrl}${url}`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        ...getBrowserAuthHeaders(),
        ...headers,
      },
      body: data,
      signal: AbortSignal.timeout(UPLOAD_API_TIMEOUT_MS),
    });

    if (!response.ok) {
      let errData: any = null;
      try {
        errData = await response.json();
      } catch (_) {}
      throw new ApiError(response.status, response.statusText, errData);
    }

    if (response.status === 204) return undefined as TResponse;
    return (await response.json()) as TResponse;
  }

  async patch<TRequest, TResponse>(
    url: string,
    data: TRequest,
    headers?: HeadersInit,
  ): Promise<TResponse> {
    const response = await this.fetchWithAuth(`${this.baseUrl}${url}`, {
      method: "PATCH",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...getBrowserAuthHeaders(),
        ...headers,
      },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(DEFAULT_API_TIMEOUT_MS),
    });

    if (!response.ok) {
      let errData: any = null;
      try {
        errData = await response.json();
      } catch (_) {}
      throw new ApiError(response.status, response.statusText, errData);
    }

    if (response.status === 204) return undefined as TResponse;
    return (await response.json()) as TResponse;
  }

  async delete<TResponse, TRequest = undefined>(
    url: string,
    data?: TRequest,
    headers?: HeadersInit,
  ): Promise<TResponse> {
    const config: RequestInit = {
      method: "DELETE",
      headers: {
        Accept: "application/json",
        ...(data !== undefined ? { "Content-Type": "application/json" } : {}),
        ...getBrowserAuthHeaders(),
        ...headers,
      },
      signal: AbortSignal.timeout(DEFAULT_API_TIMEOUT_MS),
    };

    if (data !== undefined) {
      config.body = JSON.stringify(data);
    }

    const response = await this.fetchWithAuth(`${this.baseUrl}${url}`, config);

    if (!response.ok) {
      let errData: any = null;
      try {
        errData = await response.json();
      } catch (_) {}
      throw new ApiError(response.status, response.statusText, errData);
    }

    if (response.status === 204) return undefined as TResponse;
    return (await response.json()) as TResponse;
  }

  private async fetchWithAuth(
    input: RequestInfo | URL,
    init: RequestInit,
    signal?: AbortSignal | null,
  ): Promise<Response> {
    const response = await fetch(input, init);

    if (response.status !== 401 || signal?.aborted || this.isAuthOrGuestRequest(input)) {
      return response;
    }

    const rejectedToken = new Headers(init.headers).get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] ?? null;
    let tokens: TokenPairResponse | null;
    try {
      tokens = await this.refreshBrowserTokens(rejectedToken);
    } catch (error) {
      if (error instanceof ApiError && [401, 403, 404].includes(error.status) && typeof window !== "undefined") {
        const guestRead = (init.method ?? "GET") === "GET" &&
          isGuestAccessiblePath(window.location.pathname, isMobileUserAgent(navigator.userAgent));
        if (!guestRead) redirectToLogin();
      }
      throw error;
    }

    if (!tokens) return response;
    assertSameAccessTokenOwner(rejectedToken, tokens.access_token);

    const timeout = AbortSignal.timeout(DEFAULT_API_TIMEOUT_MS);
    return fetch(input, {
      ...init,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: {
        ...this.headersToRecord(init.headers),
        Authorization: `Bearer ${tokens.access_token}`,
      },
    });
  }

  private isAuthOrGuestRequest(input: RequestInfo | URL): boolean {
    const url = String(input);
    return (
      /\/api\/session\/(?:login|register|access-confirm|access-complete|refresh|logout)$/.test(url) ||
      url.endsWith(API_ENDPOINTS.AUTH.REFRESH) ||
      url.endsWith(API_ENDPOINTS.AUTH.LOGIN) ||
      url.endsWith(API_ENDPOINTS.AUTH.REGISTER) ||
      url.endsWith(API_ENDPOINTS.AUTH.LOGOUT) ||
      url.includes("/auth/access-") ||
      url.includes("/auth/register") ||
      url.includes("/auth/forgot-password") ||
      url.includes("/auth/reset-password")
    );
  }

  async refreshBrowserTokens(rejectedAccessToken?: string | null): Promise<TokenPairResponse | null> {
    if (typeof window === "undefined") return null;
    if (ongoingRefreshPromise) return ongoingRefreshPromise;
    const previousToken = rejectedAccessToken === undefined ? getBrowserCookieValue("access_token") : rejectedAccessToken;
    const replacementToken = () => [
      safeLocalStorage.getItem("access_token"),
      safeSessionStorage.getItem("access_token"),
      getBrowserCookieValue("access_token"),
    ].find(token => token && token !== previousToken && isAccessTokenValid(token));
    const refresh = async (waitForPeer = false): Promise<TokenPairResponse | null> => {
      let currentToken = replacementToken();
      // A late 401 can arrive after the peer released its lock but before its token is visible.
      if (!currentToken && (waitForPeer || (previousToken && isAccessTokenValid(previousToken)))) {
        for (const delay of waitForPeer ? [16, 32, 64, 128] : [16, 32]) {
          await new Promise(resolve => window.setTimeout(resolve, delay));
          currentToken = replacementToken();
          if (currentToken) break;
        }
      }
      if (currentToken) {
        assertSameAccessTokenOwner(previousToken, currentToken);
        storeBrowserAuthTokens({ accessToken: currentToken, refreshToken: "", remember: getBrowserCookieValue("grocery_remember") !== "0" });
        return { access_token: currentToken, refresh_token: "" };
      }
      const storedRefreshToken = getStoredRefreshToken();
      if (!storedRefreshToken) {
        clearBrowserAuth();
        throw new ApiError(401, "Unauthorized", { detail: "Войдите в аккаунт" });
      }
      const response = await fetch("/api/session/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ refresh_token: storedRefreshToken.token }),
        signal: AbortSignal.timeout(DEFAULT_API_TIMEOUT_MS),
      });
      const data = await response.json();
      const latest = replacementToken();
      if (latest) assertSameAccessTokenOwner(previousToken, latest);
      if (!response.ok) {
        if ([401, 403, 404].includes(response.status)) clearBrowserAuth();
        throw new ApiError(response.status, response.statusText, data);
      }
      const tokens = data as TokenPairResponse;
      assertSameAccessTokenOwner(previousToken, tokens.access_token);
      storeBrowserAuthTokens({
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        remember: storedRefreshToken.remember,
      });
      return tokens;
    };
    const run = async (): Promise<TokenPairResponse | null> => {
      if (!navigator.locks) return refresh();
      const lockName = "grocery-session-refresh";
      return await navigator.locks.request(lockName, { ifAvailable: true }, async lock => {
        if (lock) return refresh();
        return await navigator.locks.request(lockName, () => refresh(true));
      });
    };
    ongoingRefreshPromise = run().finally(() => {
      ongoingRefreshPromise = null;
    });
    return ongoingRefreshPromise;
  }

  private getRequestEndpoint(url: string): string {
    if (
      typeof window !== "undefined" &&
      [
        API_ENDPOINTS.AUTH.ACCESS_CONFIRM,
        API_ENDPOINTS.AUTH.ACCESS_COMPLETE,
        API_ENDPOINTS.AUTH.LOGIN,
        API_ENDPOINTS.AUTH.REGISTER,
        API_ENDPOINTS.AUTH.LOGOUT,
        API_ENDPOINTS.AUTH.CHANGE_PASSWORD,
      ].some((endpoint) => endpoint === url)
    ) {
      return "/api/session/" + url.split("/").pop();
    }
    return `${this.baseUrl}${url}`;
  }

  private headersToRecord(headers: HeadersInit | undefined): Record<string, string> {
    if (!headers) {
      return {};
    }

    if (headers instanceof Headers) {
      return Object.fromEntries(headers.entries());
    }

    if (Array.isArray(headers)) {
      return Object.fromEntries(headers);
    }

    return headers;
  }

  private hasAuthorizationHeader(headers: Record<string, string>): boolean {
    return Object.keys(headers).some((key) => key.toLowerCase() === "authorization");
  }

  private createRequestUrl(url: string): URL {
    const requestUrl = `${this.baseUrl}${url}`;

    if (this.baseUrl) {
      return new URL(requestUrl);
    }

    if (typeof window !== "undefined") {
      return new URL(requestUrl, window.location.origin);
    }

    return new URL(requestUrl, "http://localhost");
  }
}

export const apiClient = new ApiClient({ baseUrl: API_BASE_URL });

export const ensureAccessToken = async (): Promise<string | null> => {
  if (typeof window === "undefined") return null;
  const token =
    safeLocalStorage.getItem("access_token") ??
    safeSessionStorage.getItem("access_token") ??
    getBrowserCookieValue("access_token");
  if (token && isAccessTokenValid(token)) return token;
  return (await apiClient.refreshBrowserTokens(token ?? null))?.access_token ?? null;
};
