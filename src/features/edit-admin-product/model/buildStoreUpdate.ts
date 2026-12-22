import type { AdminProductDetailResponse, AdminProductStoreResponse, AdminProductStoreUpdateRequest } from "@/entities/admin-product";

export const buildStoreUpdate = (
  draft: AdminProductStoreResponse,
  saved: AdminProductStoreResponse,
): AdminProductStoreUpdateRequest => {
  const changes: AdminProductStoreUpdateRequest = {};
  const stock = draft.stock_quantity;
  if (!stock || Number(stock) !== Number(saved.stock_quantity)) changes.stock_quantity = stock;

  if (draft.uses_base_price) {
    if (!saved.uses_base_price) changes.price = null;
    return changes;
  }

  const price = draft.price;
  if (saved.uses_base_price || !price || Number(price) !== Number(saved.price)) changes.price = price;

  const oldPrice = draft.old_price || null;
  const previous = saved.uses_base_price ? null : saved.old_price;
  if (oldPrice === null || previous === null ? oldPrice !== previous : Number(oldPrice) !== Number(previous)) {
    changes.old_price = oldPrice;
  }
  return changes;
};

export type StoreDraft = Partial<Pick<AdminProductStoreResponse, "stock_quantity" | "uses_base_price" | "price" | "old_price">>;

export const buildStoreRows = (
  saved: AdminProductStoreResponse[],
  drafts: Record<number, StoreDraft>,
  product: Pick<AdminProductDetailResponse, "price" | "old_price">,
) => {
  const rows = saved.map(store => {
    const edits = drafts[store.store_id];
    const useBase = edits?.uses_base_price ?? store.uses_base_price;
    const source = useBase || store.uses_base_price ? product : store;
    const draft = {
      ...store,
      uses_base_price: useBase,
      stock_quantity: edits?.stock_quantity ?? String(Number(store.stock_quantity)),
      price: String(Number(source.price)),
      old_price: source.old_price == null ? null : String(Number(source.old_price)),
    };
    if (!useBase) {
      if (edits?.price !== undefined) draft.price = edits.price;
      if (edits?.old_price !== undefined) draft.old_price = edits.old_price;
    }
    return { draft, changes: buildStoreUpdate(draft, store) };
  });
  return { rows, updates: rows.filter(row => Object.keys(row.changes).length > 0) };
};
