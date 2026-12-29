import { adminApiClient, apiClient, API_ENDPOINTS } from "@/shared/api";
import type {
  NotificationListParams,
  NotificationListResponse,
  NotificationResponse,
  TestEmailNotificationRequest,
  TestNotificationResponse,
  TestTelegramNotificationRequest,
} from "../types";

const getAuthHeaders = (accessToken?: string | null): HeadersInit | undefined => {
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined;
};

export const notificationApi = {
  getUnreadCount: async (accessToken?: string | null): Promise<{ unread_count: number }> => {
    return apiClient.get<{ unread_count: number }>(
      API_ENDPOINTS.NOTIFICATION.UNREAD_COUNT,
      undefined,
      getAuthHeaders(accessToken),
    );
  },

  getList: async (
    params: NotificationListParams = {},
    accessToken?: string | null,
  ): Promise<NotificationListResponse> => {
    return apiClient.get<NotificationListResponse>(
      API_ENDPOINTS.NOTIFICATION.LIST,
      {
        unread_only: params.unread_only,
        type: params.type,
        page: params.page ?? 1,
        limit: params.limit ?? 20,
      },
      getAuthHeaders(accessToken),
    );
  },

  markAsRead: async (
    notificationId: number,
    accessToken?: string | null,
    orderId?: number,
  ): Promise<NotificationResponse> => {
    const path = API_ENDPOINTS.NOTIFICATION.READ_BY_ID(notificationId);
    return apiClient.patch<undefined, NotificationResponse>(
      orderId ? path + "?order_id=" + orderId : path,
      undefined,
      getAuthHeaders(accessToken),
    );
  },

  markAllAsRead: async (
    accessToken?: string | null,
    notificationIds?: number[],
  ): Promise<{ updated_count: number }> => {
    return apiClient.patch<number[] | undefined, { updated_count: number }>(
      API_ENDPOINTS.NOTIFICATION.READ_ALL,
      notificationIds,
      getAuthHeaders(accessToken),
    );
  },

  sendTestEmail: async (
    data: TestEmailNotificationRequest,
  ): Promise<TestNotificationResponse> => {
    return adminApiClient.post<TestEmailNotificationRequest, TestNotificationResponse>(
      API_ENDPOINTS.NOTIFICATION.TEST_EMAIL,
      data,
    );
  },

  sendTestTelegram: async (
    data: TestTelegramNotificationRequest,
  ): Promise<TestNotificationResponse> => {
    return adminApiClient.post<TestTelegramNotificationRequest, TestNotificationResponse>(
      API_ENDPOINTS.NOTIFICATION.TEST_TELEGRAM,
      data,
    );
  },
};
