export type WeightItem = {
  id: number;
  name: string;
  article?: string | null;
  preview_image_url?: string | null;
  product_type: string;
  unit: string;
  price: string;
  final_price: string;
  quantity: string;
};

export type PackingSlip = {
  order_number: string;
  payment_provider?: string | null;
  final_price: string;
  delivery_price: string;
  items: WeightItem[];
};

export type Weighing = { weights?: Record<string, string> };

export function calculateWeight(slip: PackingSlip, draft: Record<number, string>) {
  const errors: Record<number, string> = {};
  const weights: Record<string, string> = {};
  let difference = 0;
  for (const item of slip.items) {
    if (item.product_type !== "weight") continue;
    const value = (draft[item.id] ?? String(item.quantity)).trim().replace(",", ".");
    const grams = Math.round(Number(value) * 1000);
    const maximum = Math.round(Number(item.quantity) * 1000);
    const cents = Math.round(Number(item.price) * 100);
    const original = Math.round(Number(item.final_price) * 100);
    if (!item.id || !item.price || item.final_price == null || !(maximum > 0) ||
        !Number.isSafeInteger(cents * maximum + 500) || !Number.isSafeInteger(original)) {
      errors[item.id] = "Обновите заказ, чтобы проверить вес и цену.";
    } else if (!/^\d+(\.\d{1,3})?$/.test(value) || grams < 1) {
      errors[item.id] = "Введите вес от 0,001 кг, до трёх знаков после запятой.";
    } else if (grams > maximum) {
      errors[item.id] = `Не больше ${(maximum / 1000).toLocaleString("ru-RU")} кг по заказу.`;
    } else if (grams < maximum) {
      // Как в API, округляем каждую строку до копейки и сохраняем скидки всего заказа.
      difference += original - Math.floor((cents * grams + 500) / 1000);
      weights[item.id] = (grams / 1000).toFixed(3);
    }
  }
  const total = Math.round(Number(slip.final_price) * 100) - difference;
  const delivery = Math.round(Number(slip.delivery_price) * 100);
  const valid = Number.isSafeInteger(total) && total > delivery && difference >= 0 && !Object.keys(errors).length;
  return { errors, valid, total: total / 100, difference: difference / 100, weights };
}
