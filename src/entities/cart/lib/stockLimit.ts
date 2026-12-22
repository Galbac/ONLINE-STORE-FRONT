export function getStockLimit(
  quantity: number,
  step: number,
  stockQuantity: string | number | null | undefined,
  unit: string,
) {
  if (stockQuantity == null || stockQuantity === "") return null;
  const stock = Math.round(Number(stockQuantity) * 1000);
  const current = Math.round(quantity * 1000);
  const increment = Math.round(step * 1000);
  if (!Number.isFinite(stock) || current + increment <= stock) return null;

  const format = (value: number) =>
    [(value / 1000).toLocaleString("ru-RU", { maximumFractionDigits: 3 }), unit]
      .filter(Boolean)
      .join(" ");
  const available = stock > 0 ? "В магазине осталось " + format(stock) : "Нет в наличии";
  if (current === stock && stock > 0) {
    return { label: "В корзине весь остаток магазина", atStock: true };
  }
  return {
    label: current < stock ? available + ". Шаг " + format(increment) : available,
    atStock: false,
  };
}
