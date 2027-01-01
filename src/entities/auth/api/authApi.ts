import { apiClient, API_ENDPOINTS } from "@/shared/api";
import type {
  AccessStart, AccessChallenge, AccessComplete, AccessResult, AuthResponse,
  ChangePasswordRequest,
  CurrentUserResponse,
  ForgotPasswordRequest,
  LogoutRequest,
  MessageResponse,
  RefreshTokenRequest,
  RegisterAuthResponse,
  ResetPasswordRequest,
  SendRegisterOtpRequest,
  SendRegisterOtpResponse,
  TokenPairResponse,
  UserLoginRequest,
  UserRegisterRequest,
} from "../types";

export const authApi = {
  startAccess: (data: AccessStart) =>
    apiClient.post<AccessStart, AccessChallenge>(API_ENDPOINTS.AUTH.ACCESS_START, data),
  confirmAccess: (data: { challenge_id: string; code?: string }) =>
    apiClient.post<typeof data, AccessResult>(API_ENDPOINTS.AUTH.ACCESS_CONFIRM, data),
  completeAccess: (data: AccessComplete) =>
    apiClient.post<AccessComplete, AuthResponse | MessageResponse>(API_ENDPOINTS.AUTH.ACCESS_COMPLETE, data),
  startProfileEmail: (email: string) =>
    apiClient.post<{ email: string; channel: "website" }, AccessChallenge>(
      API_ENDPOINTS.AUTH.PROFILE_EMAIL_START, { email, channel: "website" },
    ),

  login: async (data: UserLoginRequest & { remember?: boolean }): Promise<AuthResponse> => {
    return apiClient.post<UserLoginRequest, AuthResponse>(API_ENDPOINTS.AUTH.LOGIN, data);
  },

  sendRegisterOtp: async (data: SendRegisterOtpRequest): Promise<SendRegisterOtpResponse> => {
    return apiClient.post<SendRegisterOtpRequest, SendRegisterOtpResponse>(
      API_ENDPOINTS.AUTH.REGISTER_SEND_OTP,
      data,
    );
  },

  registerCallStatus: async (data: { email: string; phone: string; challenge_id: string }) =>
    apiClient.post<typeof data, { confirmed: boolean }>(API_ENDPOINTS.AUTH.REGISTER_CALL_STATUS, data),

  register: async (data: UserRegisterRequest): Promise<RegisterAuthResponse> => {
    return apiClient.post<UserRegisterRequest, RegisterAuthResponse>(
      API_ENDPOINTS.AUTH.REGISTER,
      data,
    );
  },

  forgotPassword: async (data: ForgotPasswordRequest): Promise<MessageResponse> => {
    return apiClient.post<ForgotPasswordRequest, MessageResponse>(
      API_ENDPOINTS.AUTH.FORGOT_PASSWORD,
      data,
    );
  },

  resetPassword: async (data: ResetPasswordRequest): Promise<MessageResponse> => {
    return apiClient.post<ResetPasswordRequest, MessageResponse>(
      API_ENDPOINTS.AUTH.RESET_PASSWORD,
      data,
    );
  },

  getMe: async (accessToken: string): Promise<CurrentUserResponse> => {
    return apiClient.get<CurrentUserResponse>(API_ENDPOINTS.AUTH.ME, undefined, {
      Authorization: `Bearer ${accessToken}`,
    });
  },

  refresh: async (_data: RefreshTokenRequest): Promise<TokenPairResponse> => {
    const tokens = await apiClient.refreshBrowserTokens();
    if (!tokens) throw new Error("Не удалось восстановить сессию");
    return { ...tokens, token_type: "bearer" };
  },

  logout: async (data: LogoutRequest): Promise<MessageResponse> => {
    const { unsubscribeFromPush } = await import("@/shared/lib/push-notifications");
    await unsubscribeFromPush();
    return apiClient.post<LogoutRequest, MessageResponse>(API_ENDPOINTS.AUTH.LOGOUT, data);
  },

  changePassword: async (
    data: ChangePasswordRequest,
    accessToken?: string | null,
  ): Promise<MessageResponse> => {
    return apiClient.post<ChangePasswordRequest, MessageResponse>(
      API_ENDPOINTS.AUTH.CHANGE_PASSWORD,
      data,
      accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
    );
  },
};
