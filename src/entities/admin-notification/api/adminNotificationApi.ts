import { adminApiClient, API_ENDPOINTS } from "@/shared/api";
import type {
  PushOptions, PushDashboard, PushCampaign,
  AdminNotificationMessageResponse,
  AdminNotificationSettingsPayload,
  AdminNotificationSettingsResponse,
  AdminNotificationTestEmailPayload,
  AdminNotificationTestTelegramPayload,
} from "../types";

export const adminNotificationApi = {
  getPush: () => adminApiClient.get<PushDashboard>(API_ENDPOINTS.ADMIN.NOTIFICATION_PUSH),
  savePush: (data: PushOptions, expected: PushOptions) =>
    adminApiClient.patch<PushOptions & { expected_options: PushOptions }, PushOptions>(
      API_ENDPOINTS.ADMIN.NOTIFICATION_PUSH, { ...data, expected_options: expected },
    ),
  sendPush: (data: PushCampaign, mode: "test" | "campaign") =>
    adminApiClient.post<PushCampaign, { queued: number; image: string | null }>(
      API_ENDPOINTS.ADMIN.NOTIFICATION_PUSH + "/" + mode, data,
    ),

  getSettings: async (accessToken?: string | null, signal?: AbortSignal): Promise<AdminNotificationSettingsResponse> => {
    return adminApiClient.get<AdminNotificationSettingsResponse>(
      API_ENDPOINTS.ADMIN.NOTIFICATION_SETTINGS,
      undefined,
      getAuthHeaders(accessToken),
      signal,
    );
  },

  updateSettings: async (
    data: AdminNotificationSettingsPayload,
    accessToken?: string | null,
  ): Promise<AdminNotificationSettingsResponse> => {
    return adminApiClient.patch<
      AdminNotificationSettingsPayload,
      AdminNotificationSettingsResponse
    >(API_ENDPOINTS.ADMIN.NOTIFICATION_SETTINGS, data, getAuthHeaders(accessToken));
  },

  sendTestEmail: async (
    data: AdminNotificationTestEmailPayload,
    accessToken?: string | null,
  ): Promise<AdminNotificationMessageResponse> => {
    return adminApiClient.post<AdminNotificationTestEmailPayload, AdminNotificationMessageResponse>(
      API_ENDPOINTS.ADMIN.NOTIFICATION_TEST_EMAIL,
      data,
      getAuthHeaders(accessToken),
    );
  },

  sendTestTelegram: async (
    data: AdminNotificationTestTelegramPayload,
    accessToken?: string | null,
  ): Promise<AdminNotificationMessageResponse> => {
    return adminApiClient.post<
      AdminNotificationTestTelegramPayload,
      AdminNotificationMessageResponse
    >(API_ENDPOINTS.ADMIN.NOTIFICATION_TEST_TELEGRAM, data, getAuthHeaders(accessToken));
  },
};

const getAuthHeaders = (accessToken?: string | null): HeadersInit | undefined => {
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined;
};
