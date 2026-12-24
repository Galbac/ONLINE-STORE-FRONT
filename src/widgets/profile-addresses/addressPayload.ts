import type { AddressCreateRequest } from "@/entities/profile";
import type { Address } from "./types";

export const addressPayload = (data: Omit<Address, "id">): AddressCreateRequest => ({
  title: data.title?.trim() || null,
  city: data.city,
  street: data.street,
  latitude: data.latitude ?? null,
  longitude: data.longitude ?? null,
  house: data.house,
  building: data.building ?? null,
  apartment: data.apartment ?? null,
  entrance: data.entrance ?? null,
  floor: data.floor ?? null,
  intercom: data.intercom ?? null,
  comment: data.comment ?? null,
  is_default: data.isDefault,
});
