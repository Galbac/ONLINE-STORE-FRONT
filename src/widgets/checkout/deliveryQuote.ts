import type { DeliveryCalculateResponse } from "@/entities/delivery";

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
