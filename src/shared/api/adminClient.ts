import { safeLocalStorage, safeSessionStorage } from "../lib/safe-storage";
import { localizeErrorMessage } from "../lib/format/localize-error";
import { notifyLogout } from "../lib/auth-token/logout";
import { API_BASE_URL, API_ENDPOINTS } from "./endpoints";

interface AdminApiClientConfig {
  baseUrl: string;
}

interface AdminAuthTokens {
  accessToken: string;
  refreshToken: string;
  remember: boolean;
}

const DEFAULT_ADMIN_TIMEOUT_MS = 15000;
const UPLOAD_ADMIN_TIMEOUT_MS = 60000;
const AUTH_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

const getBrowserAdminAuthHeaders = (): HeadersInit => {
  if (typeof window === "undefined") {
    return {};
  }

  const accessToken = getStoredAdminAccessToken();

  return accessToken ? { Authorization: `Bearer ${accessToken}` } : {};
};

export const getStoredAdminAccessToken = (): string | null => {
  if (typeof window === "undefined") {
    return null;
  }

  const cookie = document.cookie.split("; ").find((value) => value.startsWith("admin_access_token="));
  return (
    safeLocalStorage.getItem("admin_access_token") ??
    safeSessionStorage.getItem("admin_access_token") ??
    (cookie ? decodeURIComponent(cookie.slice("admin_access_token=".length)) : null)
  );
};

export const getStoredAdminRefreshToken = (): string | null => {
  if (typeof window === "undefined") {
    return null;
  }

  return (
    safeLocalStorage.getItem("admin_refresh_token") ??
    safeSessionStorage.getItem("admin_refresh_token")
  );
};

export const storeAdminAuthTokens = ({
  accessToken,
  refreshToken,
  remember,
}: AdminAuthTokens): void => {
  if (typeof window === "undefined") {
    return;
  }

  const targetStorage = remember ? safeLocalStorage : safeSessionStorage;
  const staleStorage = remember ? safeSessionStorage : safeLocalStorage;
  const cookieMaxAge = remember ? `; max-age=${AUTH_COOKIE_MAX_AGE_SECONDS}` : "";

  staleStorage.removeItem("admin_access_token");
  staleStorage.removeItem("admin_refresh_token");
  targetStorage.removeItem("admin_access_token");
  targetStorage.removeItem("admin_refresh_token");
  targetStorage.setItem("admin_access_token", accessToken);
  targetStorage.setItem("admin_refresh_token", refreshToken);
  document.cookie = `admin_access_token=${encodeURIComponent(
    accessToken,
  )}; path=/; samesite=lax${cookieMaxAge}`;
};

export const clearStoredAdminAuth = (): void => {
  if (typeof window === "undefined") {
    return;
  }

  safeLocalStorage.removeItem("admin_access_token");
  safeLocalStorage.removeItem("admin_refresh_token");
  safeSessionStorage.removeItem("admin_access_token");
  safeSessionStorage.removeItem("admin_refresh_token");
  document.cookie = "admin_access_token=; path=/; max-age=0; samesite=lax";
  notifyLogout("admin");
};

const redirectToAdminLogin = (): void => {
  const next = window.location.pathname + window.location.search;
  clearStoredAdminAuth();
  window.location.assign(`/admin/login?next=${encodeURIComponent(next)}`);
};

export class AdminApiError extends Error {
  readonly detail: string | null;
  readonly status: number;
  readonly statusText: string;

  constructor(status: number, statusText: string, detail: string | null = null) {
    super(
      detail
        ? `Admin API request failed: ${status} ${detail}`
        : `Admin API request failed: ${status} ${statusText}`,
    );
    this.name = "AdminApiError";
    this.detail = detail;
    this.status = status;
    this.statusText = statusText;
  }
}

function notifyCountChange(url: string) {
  if (typeof window !== "undefined" && /^\/api\/admin\/((products|categories|promo-codes|users|staff|banners)(\/\d+)?|uploads\/(image|\d+))$/.test(url)) {
    window.dispatchEvent(new Event("admin:counts-updated"));
  }
}

class AdminApiClient {
  private readonly baseUrl: string;

  constructor(config: AdminApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, "");
  }

  async get<TResponse>(
    url: string,
    params?: Record<string, string | number | boolean | null | undefined>,
    headers?: HeadersInit,
    signal?: AbortSignal,
  ): Promise<TResponse> {
    const requestUrl = this.createRequestUrl(url);

    Object.entries(params ?? {}).forEach(([key, value]) => {
      if (value !== null && value !== undefined) {
        requestUrl.searchParams.set(key, String(value));
      }
    });

    const response = await fetch(requestUrl, {
      headers: {
        Accept: "application/json",
        ...getBrowserAdminAuthHeaders(),
        ...headers,
      },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(DEFAULT_ADMIN_TIMEOUT_MS)]) : AbortSignal.timeout(DEFAULT_ADMIN_TIMEOUT_MS),
    });

    if (response.status === 401 && !this.isLoginRequest(url) && typeof window !== "undefined") {
      redirectToAdminLogin();
    }

    if (!response.ok) {
      throw await this.createError(response);
    }

    return this.readResponse<TResponse>(response);
  }

  async getText(
    url: string,
    params?: Record<string, string | number | boolean | null | undefined>,
    headers?: HeadersInit,
  ): Promise<string> {
    const requestUrl = this.createRequestUrl(url);

    Object.entries(params ?? {}).forEach(([key, value]) => {
      if (value !== null && value !== undefined) {
        requestUrl.searchParams.set(key, String(value));
      }
    });

    const response = await fetch(requestUrl, {
      headers: {
        Accept: "text/html, text/plain, */*",
        ...getBrowserAdminAuthHeaders(),
        ...headers,
      },
      signal: AbortSignal.timeout(DEFAULT_ADMIN_TIMEOUT_MS),
    });

    if (response.status === 401 && !this.isLoginRequest(url) && typeof window !== "undefined") {
      redirectToAdminLogin();
    }

    if (!response.ok) {
      throw await this.createError(response);
    }

    return response.text();
  }

  async post<TRequest, TResponse>(
    url: string,
    data?: TRequest,
    headers?: HeadersInit,
    signal?: AbortSignal,
  ): Promise<TResponse> {
    const config: RequestInit = {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...getBrowserAdminAuthHeaders(),
        ...headers,
      },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(DEFAULT_ADMIN_TIMEOUT_MS)]) : AbortSignal.timeout(DEFAULT_ADMIN_TIMEOUT_MS),
    };

    if (data !== undefined) {
      config.body = JSON.stringify(data);
    }

    const response = await fetch(`${this.baseUrl}${url}`, config);

    if (response.status === 401 && !this.isLoginRequest(url) && typeof window !== "undefined") {
      redirectToAdminLogin();
    }

    if (!response.ok) {
      throw await this.createError(response);
    }

    notifyCountChange(url);
    return this.readResponse<TResponse>(response);
  }

  async postForm<TResponse>(
    url: string,
    data: FormData,
    headers?: HeadersInit,
  ): Promise<TResponse> {
    const response = await fetch(`${this.baseUrl}${url}`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        ...getBrowserAdminAuthHeaders(),
        ...headers,
      },
      body: data,
      signal: AbortSignal.timeout(UPLOAD_ADMIN_TIMEOUT_MS),
    });

    if (response.status === 401 && !this.isLoginRequest(url) && typeof window !== "undefined") {
      redirectToAdminLogin();
    }

    if (!response.ok) {
      throw await this.createError(response);
    }

    notifyCountChange(url);
    return this.readResponse<TResponse>(response);
  }

  async patch<TRequest, TResponse>(
    url: string,
    data: TRequest,
    headers?: HeadersInit,
  ): Promise<TResponse> {
    const response = await fetch(`${this.baseUrl}${url}`, {
      method: "PATCH",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...getBrowserAdminAuthHeaders(),
        ...headers,
      },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(DEFAULT_ADMIN_TIMEOUT_MS),
    });

    if (response.status === 401 && !this.isLoginRequest(url) && typeof window !== "undefined") {
      redirectToAdminLogin();
    }

    if (!response.ok) {
      throw await this.createError(response);
    }

    return this.readResponse<TResponse>(response);
  }

  async delete<TResponse>(url: string, headers?: HeadersInit): Promise<TResponse> {
    const response = await fetch(`${this.baseUrl}${url}`, {
      method: "DELETE",
      headers: {
        Accept: "application/json",
        ...getBrowserAdminAuthHeaders(),
        ...headers,
      },
      signal: AbortSignal.timeout(DEFAULT_ADMIN_TIMEOUT_MS),
    });

    if (response.status === 401 && !this.isLoginRequest(url) && typeof window !== "undefined") {
      redirectToAdminLogin();
    }

    if (!response.ok) {
      throw await this.createError(response);
    }

    notifyCountChange(url);
    return this.readResponse<TResponse>(response);
  }

  private async readResponse<TResponse>(response: Response): Promise<TResponse> {
    if (response.status === 204) return undefined as TResponse;
    return (await response.json()) as TResponse;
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

  private isLoginRequest(url: string): boolean {
    return url === API_ENDPOINTS.ADMIN_AUTH.LOGIN;
  }

  private async createError(response: Response): Promise<AdminApiError> {
    return new AdminApiError(
      response.status,
      response.statusText,
      await this.readErrorDetail(response),
    );
  }

  private async readErrorDetail(response: Response): Promise<string | null> {
    try {
      const data: unknown = await response.json();

      if (isRecord(data)) {
        if (typeof window !== "undefined" && Array.isArray(data.detail)) {
          window.dispatchEvent(new CustomEvent("grocery:invalid-fields", { detail: data.detail }));
        }
        if (typeof data.message === "string") {
          return localizeErrorMessage(data.message);
        }
        if (typeof data.detail === "string") {
          return localizeErrorMessage(data.detail);
        }
        if (Array.isArray(data.detail) && data.detail.length > 0) {
          const first = data.detail[0];
          if (isRecord(first)) {
            const loc = Array.isArray(first.loc)
              ? first.loc.filter((item) => item !== "body").join(" -> ")
              : "";
            const msg = typeof first.msg === "string" ? localizeErrorMessage(first.msg) : "Неверные данные";
            return loc ? `${loc}: ${msg}` : msg;
          }
        }
      }
    } catch {
      return null;
    }

    return null;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null && !Array.isArray(value);
};

export const adminApiClient = new AdminApiClient({ baseUrl: API_BASE_URL });


export const getAdminErrorMessage = (error: unknown, fallback: string): string => {
  if (error instanceof AdminApiError && error.detail) {
    return error.detail;
  }
  if (error instanceof Error && error.message && !error.message.startsWith("Admin API request failed")) {
    return localizeErrorMessage(error.message);
  }
  return fallback;
};
