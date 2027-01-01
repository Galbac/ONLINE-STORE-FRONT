import type { MessageResponse } from "@/entities/auth";
import { apiClient, API_ENDPOINTS } from "@/shared/api";
import type { UserMeDeleteRequest, UserMeResponse, UserMeUpdateRequest } from "../types";

const getAuthHeaders = (accessToken?: string | null): HeadersInit | undefined => {
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined;
};

type PhoneChallenge = MessageResponse & { backup_call_phone?: string | null } & (
  | { verification_method: "sms"; call_phone?: null }
  | { verification_method: "call"; call_phone: string }
);

export const userApi = {
  getMe: async (accessToken?: string | null, signal?: AbortSignal): Promise<UserMeResponse> => {
    return apiClient.get<UserMeResponse>(
      API_ENDPOINTS.USER.ME,
      undefined,
      getAuthHeaders(accessToken),
      signal ? { signal } : undefined,
    );
  },

  updateMe: async (data: UserMeUpdateRequest): Promise<UserMeResponse> => {
    return apiClient.patch<UserMeUpdateRequest, UserMeResponse>(API_ENDPOINTS.USER.ME, data);
  },

  updateMarketingConsent: async (marketing_consent: boolean): Promise<UserMeResponse> => {
    return apiClient.patch<{ marketing_consent: boolean }, UserMeResponse>(
      API_ENDPOINTS.USER.MARKETING_CONSENT,
      { marketing_consent },
    );
  },

  sendPhoneOtp: async (): Promise<PhoneChallenge> => {
    return apiClient.post<undefined, PhoneChallenge>(API_ENDPOINTS.USER.PHONE_SEND_OTP);
  },

  verifyPhoneOtp: async (otp_code: string): Promise<UserMeResponse | { pending: true }> => {
    const data = { otp_code, allow_pending: otp_code === "call" };
    return apiClient.post<typeof data, UserMeResponse | { pending: true }>(API_ENDPOINTS.USER.PHONE_VERIFY_OTP, data);
  },

  deleteMe: async (data: UserMeDeleteRequest): Promise<MessageResponse> => {
    return apiClient.delete<MessageResponse, UserMeDeleteRequest>(API_ENDPOINTS.USER.ME, data);
  },
};
