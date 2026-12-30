import type { CustomerAuthSettings, RegistrationMethod } from "@/shared/config";
export interface DayScheduleItem {
  day: number;
  day_name: string;
  is_day_off: boolean;
  open_time: string | null;
  close_time: string | null;
}

export type HomeSection = "shortcuts" | "account" | "stories" | "collections" | "discounts" | "feed" | "popular" | "catalog";

export interface MobileHomeSettings {
  app_store_url?: string | null;
  google_play_url?: string | null;
  account_tiles?: ("loyalty" | "favorites" | "orders" | "coupons")[];
  support_topics?: string[];
  show_banner: boolean;
  store_map_enabled: boolean;
  nearby_stores_enabled: boolean;
  store_routes_enabled?: boolean;
  story_seconds: number;
  sections: HomeSection[];
  collection_ids: number[];
  collections_title: string;
  discounts_title: string;
  popular_title: string;
  shelf_limit: number;
  cart_shelf: "off" | "discounts" | "popular";
  empty_cart_shelf: "off" | "discounts" | "popular";
  cart_shelf_title: string;
  empty_cart_shelf_title: string;
}

export interface AdminSettingsResponse {
  mobile_home?: MobileHomeSettings;
  promo_codes_enabled?: boolean;
  loyalty_program_enabled?: boolean;
  address?: string | null;
  currency: string;
  default_city?: string | null;
  delivery_enabled: boolean;
  email?: string | null;
  maintenance_mode: boolean;
  min_order_amount: string;
  online_payment_enabled: boolean;
  pay_on_delivery_enabled: boolean;
  phone?: string | null;
  whatsapp_phone?: string | null;
  pickup_enabled: boolean;
  shop_name: string;
  customer_auth?: CustomerAuthSettings;
  registration_verification_methods?: RegistrationMethod[];
  legal_name?: string | null;
  inn?: string | null;
  ogrn?: string | null;
  phone_verification_method?: "sms" | "call";
  payment_provider?: "yookassa" | "robokassa" | "tbank" | string;
  tbank_configured?: boolean;
  tbank_mode?: "disabled" | "sandbox" | "demo" | "live";
  tbank_capture_mode?: "manual" | "automatic";
  robokassa_merchant_login?: string | null;
  robokassa_password_1_configured?: boolean;
  robokassa_password_2_configured?: boolean;
  robokassa_is_test?: boolean;
  robokassa_test_forced?: boolean;
  yookassa_shop_id?: string | null;
  yookassa_secret_key_configured?: boolean;
  updated_at?: string | null;
  working_hours?: string | null;
  schedule?: DayScheduleItem[] | null;
  is_open_now?: boolean;
  current_status_text?: string | null;
}

export type AdminSettingsPayloadValue = Partial<MobileHomeSettings> | CustomerAuthSettings | boolean | number | string | DayScheduleItem[] | RegistrationMethod[] | null;

export type AdminSettingsPayload = Record<string, AdminSettingsPayloadValue>;

export type AppStore = "app_store" | "google_play" | "rustore";

export interface AppPolicy {
  enabled: boolean;
  version: string | null;
  build: number | null;
  minimum: number | null;
  mandatory: boolean;
  mandatory_from: string | null;
  url: string;
  support_phone: string;
  title: string;
  description: string;
  changes: string;
}

export interface AppRelease {
  store: AppStore;
  revision: number;
  policy: AppPolicy;
  stats: Array<{
    version: string;
    build: number;
    installations: number;
    users: number;
    upgraded: number;
    clicks: number;
  }>;
}
