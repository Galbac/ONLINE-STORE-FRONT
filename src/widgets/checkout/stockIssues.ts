import type { CartItemResponse } from "@/entities/cart";

export interface StockReport {
  product_id: number;
  reason?: string;
  available_quantity?: number | string | null;
}

export interface StockIssue {
  item: CartItemResponse;
  available: number | null;
  suggested: number | null;
  reason?: string | undefined;
}

// Как в validate_product_quantity на сервере, шаг отсчитывается от нуля или минимума.
function suggestedQuantity(item: CartItemResponse, available: number): number | null {
  const stock = Math.round(available * 1000);
  const step = Math.round(Number(item.quantity_step ?? 1) * 1000);
  const minimum = Math.round(Number(item.min_quantity ?? item.quantity_step ?? 1) * 1000);
  if (stock < minimum || !(step > 0) || !(minimum > 0)) return null;
  const quantity = Math.max(stock - (stock % step), stock - ((stock - minimum) % step));
  return quantity >= minimum && quantity < Math.round(Number(item.quantity) * 1000)
    ? quantity / 1000
    : null;
}

export function checkoutStockIssues(
  items: CartItemResponse[],
  reports: StockReport[] = [],
): StockIssue[] {
  const issues: StockIssue[] = [];
  for (const item of items) {
    const report = reports.find((row) => row.product_id === item.product_id);
    const stock = item.is_available ? Number(item.stock_quantity) : 0;
    if (!report && stock >= Number(item.quantity)) continue;
    const reported = report?.available_quantity;
    const available =
      report && reported == null ? null : Math.min(stock, Number(reported ?? stock));
    const known =
      available !== null && Number.isFinite(available) && available >= 0 ? available : null;
    issues.push({
      item,
      available: known,
      suggested: known ? suggestedQuantity(item, known) : null,
      reason: report?.reason,
    });
  }
  return issues;
}
