import type { CustomerAuthSettings, RegistrationMethod } from "@/shared/config";
import type { DayScheduleItem, MobileHomeSettings } from "@/entities/admin-settings";

export interface PublicStoreSettingsResponse {
  mobile_home?: MobileHomeSettings;
  shop_name: string;
  phone_verification_method?: "sms" | "call";
  customer_auth?: CustomerAuthSettings;
  registration_verification_methods?: RegistrationMethod[];
  legal_name?: string | null;
  inn?: string | null;
  ogrn?: string | null;
  phone?: string | null;
  whatsapp_phone?: string | null;
  email?: string | null;
  address?: string | null;
  working_hours?: string | null;
  schedule?: DayScheduleItem[] | null;
  is_open_now?: boolean;
  current_status_text?: string | null;
  default_city?: string | null;
  min_order_amount?: string | null;
  online_payment_enabled: boolean;
  pay_on_delivery_enabled: boolean;
  maintenance_mode: boolean;
  promo_codes_enabled: boolean;
  referral_program_enabled: boolean;
  loyalty_program_enabled: boolean;
}
