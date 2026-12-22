import type { DeliveryCalculateResponse, DeliveryOptionsResponse, DeliveryTimeSlotResponse } from "@/entities/delivery";

export function bookingDeadline(slot: DeliveryTimeSlotResponse) {
  return slot.booking_closes_at ? Date.parse(slot.booking_closes_at) : Infinity;
}

export function canBook(slot: DeliveryTimeSlotResponse, now = Date.now()) {
  return slot.available && bookingDeadline(slot) > now;
}

export type DeliveryQuote = { key: string; attempt: number } & (
  | { calculation: DeliveryCalculateResponse; error?: never }
  | { error: string; calculation?: never }
);

interface QuoteInput {
  key: string;
  attempt: number;
  result: DeliveryQuote | null;
  hasLocation: boolean;
  itemsTotal: number;
  minimum: number;
  isRepricing: boolean;
}

export function deliveryQuoteState({
  key,
  attempt,
  result,
  hasLocation,
  itemsTotal,
  minimum,
  isRepricing,
}: QuoteInput) {
  const canCalculate = hasLocation && !isRepricing && itemsTotal >= minimum;
  const current = canCalculate && result?.key === key ? result : null;
  const pending = canCalculate && current?.attempt !== attempt;
  // Пока идёт повтор, сохраняем блок ошибки на месте до ответа сервера.
  const calculation = pending ? undefined : current?.calculation;
  return {
    canCalculate,
    pending,
    calculation,
    error: current?.error,
    outsideZone: calculation?.available === false,
    minOrderAmount: Number(calculation?.min_order_amount ?? minimum),
  };
}

export function checkoutMethods(options: DeliveryOptionsResponse, hasPickupPoints: boolean) {
  const pickup = options.pickup.enabled && options.pickup.has_pickup_points !== false && hasPickupPoints;
  return {
    ...options,
    pickup: { ...options.pickup, enabled: pickup },
    available: options.delivery.enabled || pickup,
  };
}
