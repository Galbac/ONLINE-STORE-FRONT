import type { AdminProductStoreResponse, AdminProductStoreUpdateRequest } from "@/entities/admin-product";

export const buildStoreUpdate = (
  form: FormData,
  saved: AdminProductStoreResponse,
  useBasePrice: boolean,
): AdminProductStoreUpdateRequest => {
  const changes: AdminProductStoreUpdateRequest = {};
  const stock = String(form.get("stock_quantity") ?? "").trim();
  if (stock && Number(stock) !== Number(saved.stock_quantity)) changes.stock_quantity = stock;

  if (useBasePrice) {
    if (!saved.uses_base_price) changes.price = null;
    return changes;
  }

  const price = String(form.get("price") ?? "").trim();
  if (saved.uses_base_price || Number(price) !== Number(saved.price)) changes.price = price;

  const oldPrice = String(form.get("old_price") ?? "").trim() || null;
  const previous = saved.uses_base_price ? null : saved.old_price;
  if (oldPrice === null || previous === null ? oldPrice !== previous : Number(oldPrice) !== Number(previous)) {
    changes.old_price = oldPrice;
  }
  return changes;
};
