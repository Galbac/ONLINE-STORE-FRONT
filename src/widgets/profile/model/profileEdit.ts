import type { UserMeResponse, UserMeUpdateRequest } from "@/entities/user";
import { formatPhoneMask, isValidPhone, normalizePhoneNumber } from "@/shared/lib/format/phone";

export interface ProfileFields {
  name: string;
  phone: string;
  email: string;
}

export const profilePhone = (phone: string) =>
  /^\+7\d{10}$/.test(phone) ? formatPhoneMask(phone) : phone;

export const validProfilePhone = (value: string, original: string) =>
  value === profilePhone(original) ||
  (/^(?:\+7|\d|\()[\d ()-]+$/.test(value.trim()) && isValidPhone(value) &&
    (!value.trim().startsWith("+") || value.replace(/\D/g, "").length === 11));

export const buildProfileUpdate = (
  user: UserMeResponse,
  values: ProfileFields,
): UserMeUpdateRequest => {
  const update: UserMeUpdateRequest = {};
  const name = values.name.trim();
  const email = values.email.trim().toLowerCase() || null;
  const phone = normalizePhoneNumber(values.phone);
  if (name !== user.name.trim()) update.name = name;
  if (email !== (user.email?.trim().toLowerCase() || null)) update.email = email;
  if (values.phone !== profilePhone(user.phone) && phone !== user.phone) update.phone = phone;
  return update;
};
