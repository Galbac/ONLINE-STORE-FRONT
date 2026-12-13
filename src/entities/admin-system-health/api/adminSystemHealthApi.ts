import { adminApiClient, AdminApiError, API_ENDPOINTS } from "@/shared/api";
import type {
  AdminHealthCheckKey,
  AdminHealthCheckResult,
  AdminSystemHealthResponse,
  HealthDbResponse,
  HealthOneCResponse,
  HealthRedisResponse,
  HealthResponse,
  HealthStorageResponse,
  RootHealthResponse,
} from "../types";

export const adminSystemHealthApi = {
  getAll: async (accessToken?: string | null): Promise<AdminSystemHealthResponse> => {
    const [api, root, database, redis, storage, oneC] = await Promise.all([
      measureHealthCheck("api", () => getApiHealth(accessToken), getGenericStatus),
      measureHealthCheck("root", () => getRootHealth(accessToken), getRootStatus),
      measureHealthCheck("database", () => getDbHealth(accessToken), getGenericStatus),
      measureHealthCheck("redis", () => getRedisHealth(accessToken), getGenericStatus),
      measureHealthCheck("storage", () => getStorageHealth(accessToken), getStorageStatus),
      measureHealthCheck("one_c", () => getOneCHealth(accessToken), getOneCStatus),
    ]);

    return {
      api,
      database,
      one_c: oneC,
      redis,
      root,
      storage,
    };
  },
};

const getApiHealth = async (accessToken?: string | null): Promise<HealthResponse> => {
  return adminApiClient.get<HealthResponse>(
    API_ENDPOINTS.HEALTH.API,
    undefined,
    getAuthHeaders(accessToken),
  );
};

const getRootHealth = async (accessToken?: string | null): Promise<RootHealthResponse> => {
  return adminApiClient.get<RootHealthResponse>(
    API_ENDPOINTS.HEALTH.ROOT,
    undefined,
    getAuthHeaders(accessToken),
  );
};

const getDbHealth = async (accessToken?: string | null): Promise<HealthDbResponse> => {
  return adminApiClient.get<HealthDbResponse>(
    API_ENDPOINTS.HEALTH.DB,
    undefined,
    getAuthHeaders(accessToken),
  );
};

const getRedisHealth = async (accessToken?: string | null): Promise<HealthRedisResponse> => {
  return adminApiClient.get<HealthRedisResponse>(
    API_ENDPOINTS.HEALTH.REDIS,
    undefined,
    getAuthHeaders(accessToken),
  );
};

const getStorageHealth = async (accessToken?: string | null): Promise<HealthStorageResponse> => {
  return adminApiClient.get<HealthStorageResponse>(
    API_ENDPOINTS.HEALTH.STORAGE,
    undefined,
    getAuthHeaders(accessToken),
  );
};

const getOneCHealth = async (accessToken?: string | null): Promise<HealthOneCResponse> => {
  return adminApiClient.get<HealthOneCResponse>(
    API_ENDPOINTS.HEALTH.ONE_C,
    undefined,
    getAuthHeaders(accessToken),
  );
};

const measureHealthCheck = async <TData>(
  key: AdminHealthCheckKey,
  request: () => Promise<TData>,
  getStatus: (data: TData) => AdminHealthCheckResult<TData>["status"],
): Promise<AdminHealthCheckResult<TData>> => {
  const startedAt = Date.now();

  try {
    const data = await request();

    return {
      data,
      key,
      responseTimeMs: Date.now() - startedAt,
      status: getStatus(data),
    };
  } catch (error) {
    const status = error instanceof AdminApiError ? error.status : null;
    const restricted = status === 401 || status === 403;
    return {
      data: null,
      error: restricted
        ? "Внутренняя проверка защищена. Состояние сервиса неизвестно."
        : status ? `Проверка вернула HTTP ${status}.` : "Не удалось выполнить проверку.",
      key,
      responseTimeMs: Date.now() - startedAt,
      status: restricted ? "restricted" : "down",
    };
  }
};

const getGenericStatus = (data: { status: string }): "down" | "ok" | "warning" => {
  const normalizedStatus = data.status.toLowerCase();

  if (normalizedStatus === "ok" || normalizedStatus === "healthy") {
    return "ok";
  }

  if (normalizedStatus === "degraded" || normalizedStatus === "warning") {
    return "warning";
  }

  return "down";
};

const getRootStatus = (data: RootHealthResponse): "down" | "ok" | "warning" => {
  return data.status ? getGenericStatus({ status: data.status }) : "warning";
};

const getStorageStatus = (data: HealthStorageResponse): "down" | "ok" | "warning" => {
  if (data.available === false || data.readable === false || data.writable === false) {
    return "down";
  }

  return getGenericStatus(data);
};

const getOneCStatus = (data: HealthOneCResponse): AdminHealthCheckResult<HealthOneCResponse>["status"] => {
  if (!data.enabled) {
    return "disabled";
  }

  if (!data.available) {
    return "down";
  }

  return getGenericStatus(data);
};

const getAuthHeaders = (accessToken?: string | null): HeadersInit | undefined => {
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined;
};
