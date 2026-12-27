"use client";

import { useUnsavedChanges } from "@/shared/lib/useUnsavedChanges";
import { Save } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { adminProductApi, type AdminProductDetailResponse, type AdminProductStoreResponse } from "@/entities/admin-product";
import { getAdminErrorMessage, getStoredAdminAccessToken } from "@/shared/api";
import { buildStoreRows, type StoreDraft } from "../model/buildStoreUpdate";

interface StoresProps {
  canUpdate: boolean;
  product: AdminProductDetailResponse;
  onSaved: () => Promise<void>;
}

export const AdminProductStores = ({ canUpdate, product, onSaved }: StoresProps) => {
  const productId = product.id;
  const [stores, setStores] = useState<AdminProductStoreResponse[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    setStores(null);
    adminProductApi.getStores(productId, getStoredAdminAccessToken())
      .then((items) => { if (active) setStores(items); })
      .catch((reason: unknown) => { if (active) setError(getAdminErrorMessage(reason, "Не удалось загрузить магазины")); });
    return () => { active = false; };
  }, [productId, attempt]);

  return (
    <section className="border-border bg-bg-primary rounded-lg border p-5 shadow-soft sm:p-6">
      <h2 className="text-lg font-bold">Цены и остатки по магазинам</h2>
      <p className="text-text-secondary mt-2 text-sm">Остатки указываются отдельно для каждого магазина. Чтобы задать свою цену, снимите галочку «Использовать общую цену».</p>
      {error ? (
        <div className="mt-4 text-sm" role="alert">
          <p className="text-error">{error}</p>
          <button type="button" className="mt-2 underline" onClick={() => setAttempt((value) => value + 1)}>Повторить</button>
        </div>
      ) : stores === null ? (
        <div aria-busy="true" className="mt-4 min-h-32" />
      ) : stores.length === 0 ? (
        <p className="text-text-secondary mt-4 text-sm">Добавьте действующий магазин в настройках доставки.</p>
      ) : (
        <StoresForm stores={stores} canUpdate={canUpdate} product={product} onSaved={onSaved} />
      )}
    </section>
  );
};

const StoresForm = ({ stores, canUpdate, product, onSaved }: StoresProps & { stores: AdminProductStoreResponse[] }) => {
  const form = useRef<HTMLFormElement>(null);
  const [saved, setSaved] = useState(stores);
  const [drafts, setDrafts] = useState<Record<number, StoreDraft>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const loadedProduct = useRef(product);
  useEffect(() => {
    if (isSaving || product === loadedProduct.current) return;
    let active = true;
    void adminProductApi.getStores(product.id, getStoredAdminAccessToken())
      .then(items => {
        if (!active) return;
        loadedProduct.current = product;
        setSaved(items);
      })
      .catch(() => {
        if (active) setMessage("Не удалось обновить остатки магазинов.");
      });
    return () => { active = false; };
  }, [product, isSaving]);

  const { rows, updates } = buildStoreRows(saved, drafts, product);

  const edit = (id: number, patch: StoreDraft) => {
    setDrafts(previous => ({ ...previous, [id]: { ...previous[id], ...patch } }));
    setErrors(previous => ({ ...previous, [id]: "" }));
    setMessage(null);
  };

  const save = async () => {
    if (!canUpdate || isSaving || !form.current?.reportValidity()) return false;
    if (!updates.length) return true;
    const priceErrors: Record<number, string> = {};
    for (const { draft, changes } of updates) {
      if (draft.uses_base_price || !("price" in changes || "old_price" in changes)) continue;
      if (draft.old_price && Number(draft.old_price) <= Number(draft.price)) {
        priceErrors[draft.store_id] = "Цена до скидки должна быть выше текущей. Если скидки нет, оставьте поле пустым.";
      }
    }
    if (Object.keys(priceErrors).length) {
      setErrors(priceErrors);
      return false;
    }
    setIsSaving(true);
    setMessage(null);
    setErrors({});
    const results = new Map<number, AdminProductStoreResponse>();
    const failures: Record<number, string> = {};
    try {
      const token = getStoredAdminAccessToken();
      for (const { draft, changes } of updates) {
        try {
          const result = await adminProductApi.updateStore(product.id, draft.store_id, changes, token);
          results.set(draft.store_id, result);
        } catch (reason: unknown) {
          failures[draft.store_id] = getAdminErrorMessage(reason, "Не удалось сохранить изменения.");
        }
      }
      setErrors(failures);
      const success = results.size === updates.length;
      if (results.size) {
        setSaved(saved.map(store => results.get(store.store_id) ?? store));
        setDrafts(Object.fromEntries(Object.entries(drafts).filter(([id]) => !results.has(Number(id)))));
        if (!success) setMessage(`Сохранено магазинов: ${results.size} из ${updates.length}.`);
        try {
          await onSaved();
        } catch {
          setMessage("Обновите страницу, чтобы увидеть общий остаток.");
        }
      }
      return success;
    } finally {
      setIsSaving(false);
    }
  };

  useUnsavedChanges(updates.length > 0, save);

  return (
    <form ref={form} className="mt-5 space-y-4" onSubmit={event => { event.preventDefault(); void save(); }}>
      {rows.map(({ draft }) => (
        <StoreFields
          key={draft.store_id}
          store={draft}
          disabled={isSaving || !canUpdate}
          error={errors[draft.store_id]}
          onChange={patch => edit(draft.store_id, patch)}
        />
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={!canUpdate || isSaving || !updates.length}
          className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:opacity-60 sm:w-auto"
        >
          <Save size={18} />
          {isSaving ? "Сохраняем…" : "Сохранить цены и остатки"}
        </button>
        {message && <p role="status" className="text-text-secondary text-sm">{message}</p>}
      </div>
    </form>
  );
};

const StoreFields = ({ store, disabled, error, onChange }: {
  store: AdminProductStoreResponse;
  disabled: boolean;
  error: string | undefined;
  onChange: (patch: StoreDraft) => void;
}) => {
  const inputClass = "border-border mt-1 h-11 w-full rounded-lg border bg-transparent px-3 text-sm disabled:opacity-50";

  return (
    <fieldset disabled={disabled} className="border-border min-w-0 rounded-lg border p-4">
      <h3 className="font-semibold">{store.store_name}</h3>
      <p className="text-text-secondary mt-1 text-sm">{store.address}</p>
      <label className="mt-4 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={store.uses_base_price} onChange={event => onChange({ uses_base_price: event.target.checked })} />
        Использовать общую цену
      </label>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <label className="text-sm">Доступный остаток
          <input className={inputClass} type="number" name="stock_quantity" min="0" step="0.001" required
            value={store.stock_quantity} onChange={event => onChange({ stock_quantity: event.target.value })} />
        </label>
        <label className="text-sm">Цена, ₽
          <input className={inputClass} type="number" name="price" min="0" step="0.01" required={!store.uses_base_price}
            disabled={store.uses_base_price} value={store.price} onChange={event => onChange({ price: event.target.value })} />
        </label>
        <label className="text-sm">Цена до скидки, ₽
          <input className={inputClass} type="number" name="old_price" min="0" step="0.01" disabled={store.uses_base_price}
            value={store.old_price ?? ""} onChange={event => onChange({ old_price: event.target.value || null })} />
        </label>
      </div>
      <p className="text-text-muted mt-2 text-xs">В резерве: {Number(store.reserved_quantity)}</p>
      {error && <p role="alert" className="text-error mt-2 text-sm">{error}</p>}
    </fieldset>
  );
};
