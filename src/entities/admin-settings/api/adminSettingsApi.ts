import { adminApiClient, API_ENDPOINTS } from "@/shared/api";
import type { AppRelease, AppStore, AdminSettingsPayload, AdminSettingsResponse } from "../types";

export const adminSettingsApi = {
  releases: () => adminApiClient.get<{ items: AppRelease[] }>(
    API_ENDPOINTS.ADMIN.SETTINGS + "/updates",
  ),
  saveRelease: (store: AppStore, data: Pick<AppRelease, "revision" | "policy"> & { confirmed_build?: number }) =>
    adminApiClient.patch<typeof data, { items: AppRelease[] }>(
      API_ENDPOINTS.ADMIN.SETTINGS + "/updates/" + store, data,
    ),

  get: async (accessToken?: string | null): Promise<AdminSettingsResponse> => {
    return adminApiClient.get<AdminSettingsResponse>(
      API_ENDPOINTS.ADMIN.SETTINGS,
      undefined,
      getAuthHeaders(accessToken),
    );
  },

  update: async (
    data: AdminSettingsPayload,
    accessToken?: string | null,
  ): Promise<AdminSettingsResponse> => {
    return adminApiClient.patch<AdminSettingsPayload, AdminSettingsResponse>(
      API_ENDPOINTS.ADMIN.SETTINGS,
      data,
      getAuthHeaders(accessToken),
    );
  },
};

const getAuthHeaders = (accessToken?: string | null): HeadersInit | undefined => {
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined;
};
