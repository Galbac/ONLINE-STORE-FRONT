import type { DayScheduleItem } from "@/entities/admin-settings";
export interface DeliveryOptionItemResponse {
  enabled: boolean;
  title: string;
  description?: string | null;
  min_order_amount?: string | null;
  base_price?: string | null;
  free_from_amount?: string | null;
  has_time_slots?: boolean | null;
  price?: string | null;
  has_pickup_points?: boolean | null;
}

export interface DeliveryOptionsResponse {
  delivery: DeliveryOptionItemResponse;
  pickup: DeliveryOptionItemResponse;
}

export interface DeliveryZoneShortResponse {
  id: number;
  name: string;
}

export interface DeliveryCalculateRequest {
  delivery_type?: "delivery" | "pickup";
  order_amount?: string | number | null;
  cart_total?: string | number | null;
  address_id?: number | null;
  pickup_point_id?: number | null;
  city?: string | null;
  street?: string | null;
  house?: string | null;
  apartment?: string | null;
}

export interface DeliveryCalculateResponse {
  order_window?: {
    is_open: boolean;
    opens_at?: string | null;
    closes_at?: string | null;
    message?: string | null;
    requires_slot?: boolean | null;
  } | null;
  available: boolean;
  delivery_price?: string | null;
  free_delivery_from?: string | null;
  amount_left_for_free_delivery?: string | null;
  min_order_amount?: string | null;
  zone?: DeliveryZoneShortResponse | null;
  message: string;
}

export interface PickupPointResponse {
  id: number;
  name: string;
  city: string;
  address: string;
  working_hours?: string | null;
  schedule?: DayScheduleItem[] | null;
  phone?: string | null;
  is_active: boolean;
  is_warehouse?: boolean;
  latitude?: string | null;
  longitude?: string | null;
}

export interface PickupPointDetailResponse extends PickupPointResponse {
  description?: string | null;
}

export interface PickupPointListResponse {
  items: PickupPointResponse[];
  total: number;
  limit: number;
  offset: number;
}

export interface DeliveryTimeSlotResponse {
  id: number;
  booking_closes_at?: string | null;
  start_time: string;
  end_time: string;
  label: string;
  available: boolean;
  orders_limit?: number | null;
  orders_count?: number | null;
  reason?: string | null;
}

export interface DeliveryTimeSlotsResponse {
  date: string;
  delivery_type: string;
  items: DeliveryTimeSlotResponse[];
}

export interface PickupPointListParams {
  city?: string;
  only_active?: boolean;
  limit?: number;
  offset?: number;
}

export interface DeliveryTimeSlotsParams {
  date: string;
  delivery_type: "delivery" | "pickup";
  pickup_point_id?: number | null;
  address_id?: number | null;
  city?: string | null;
}
