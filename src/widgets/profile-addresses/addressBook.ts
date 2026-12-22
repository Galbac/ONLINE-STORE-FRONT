import type { AddressResponse, ProfileAddressShortResponse } from "@/entities/profile";

export const formatAddress = (address: ProfileAddressShortResponse) =>
  [
    address.city,
    address.street,
    "д. " + address.house,
    address.building && "к. " + address.building,
    address.apartment && "кв. " + address.apartment,
  ]
    .filter(Boolean)
    .join(", ");

export const resolveSelection = (items: AddressResponse[], current: number | null) =>
  items.find((item) => item.id === current)?.id ??
  items.find((item) => item.is_default)?.id ??
  items[0]?.id ??
  null;

export const deliveryAddressKey = (address?: AddressResponse) =>
  address
    ? JSON.stringify([
        address.id,
        address.city,
        address.street,
        address.house,
        address.building,
        address.apartment,
      ])
    : null;

export function withSavedAddress(items: AddressResponse[], saved: AddressResponse) {
  const others = items
    .filter((item) => item.id !== saved.id)
    .map((item) => (saved.is_default && item.is_default ? { ...item, is_default: false } : item));
  return [saved, ...others].sort(
    (a, b) =>
      Number(b.is_default) - Number(a.is_default) ||
      Date.parse(b.created_at) - Date.parse(a.created_at) ||
      b.id - a.id,
  );
}

export function withoutAddress(items: AddressResponse[], removed: AddressResponse) {
  const remaining = items.filter((item) => item.id !== removed.id);
  // Список после основного адреса отсортирован от новых к старым, как при выборе замены на сервере.
  if (removed.is_default && remaining[0]) {
    remaining[0] = { ...remaining[0], is_default: true };
  }
  return remaining;
}
