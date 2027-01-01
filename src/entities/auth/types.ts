import type { AuthChannel, RegistrationMethod } from "@/shared/config";
export interface SendRegisterOtpRequest {
  verification_method: RegistrationMethod;
  email: string;
  phone?: string | null;
}

export interface SendRegisterOtpResponse {
  verification_method: RegistrationMethod;
  call_phone: string | null;
  backup_call_phone?: string | null;
  challenge_id: string | null;
  message: string;
  email: string;
  expires_in: number;
  cooldown_seconds: number;
}

export type UserRole = "customer" | "manager" | "admin" | string;

export interface UserRegisterRequest {
  verification_method: RegistrationMethod;
  challenge_id: string | null;
  name: string;
  phone: string;
  password: string;
  email: string;
  otp_code: string;
  agreed_to_privacy?: boolean;
  marketing_consent?: boolean;
}

export interface AccessStart {
  channel: AuthChannel;
  purpose: "access" | "recovery";
  method: RegistrationMethod;
  login: string;
}
export interface AccessChallenge {
  resend_after_seconds?: number;
  challenge_id: string;
  call_phone: string | null;
  backup_call_phone?: string | null;
  expires_in: number;
}
export type AccessResult = AuthResponse | {
  step: "pending" | "bind" | "register" | "recovery" | "verified";
  ticket?: string | null;
};
export interface AccessComplete {
  ticket: string;
  current_password?: string | undefined;
  password?: string | undefined;
  name?: string | undefined;
  surname?: string | undefined;
  patronymic?: string | undefined;
  birth_date?: string | undefined;
  pickup_point_id?: number | undefined;
  email?: string | undefined;
  phone?: string | undefined;
  agreed_to_privacy?: boolean;
  marketing_consent?: boolean;
}

export interface UserLoginRequest {
  channel?: AuthChannel;
  login: string;
  password: string;
}

export interface RefreshTokenRequest {
  refresh_token: string;
}

export interface LogoutRequest {
  refresh_token: string;
}

export interface ChangePasswordRequest {
  current_password?: string;
  new_password: string;
  new_password_confirm: string;
}

export interface ForgotPasswordRequest {
  login: string;
}

export interface ResetPasswordRequest {
  token: string;
  new_password: string;
  new_password_confirm: string;
}

export interface MessageResponse {
  message: string;
}

export interface TokenPairResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

export interface UserShortResponse {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  role: UserRole;
  is_active: boolean;
}

export interface AuthResponse extends TokenPairResponse {
  user: UserShortResponse;
}

export interface RegisterAuthResponse {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  role: UserRole;
  is_active: boolean;
  access_token: string;
  refresh_token: string;
  token_type: string;
}

export interface CurrentUserResponse {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  role: UserRole;
  permissions: string[];
  is_active: boolean;
  is_verified?: boolean;
  created_at: string;
}
