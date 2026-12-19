"use client";

import { useFormChanges } from "@/shared/lib/useFormChanges";
import { useEffect, useState } from "react";
import { adminProductApi, type AdminProductStoreResponse } from "@/entities/admin-product";
import { getAdminErrorMessage, getStoredAdminAccessToken } from "@/shared/api";
import { buildStoreUpdate } from "../model/buildStoreUpdate";

export const AdminProductStores = ({ canUpdate, productId, onSaved }: { canUpdate: boolean; productId: number; onSaved?: () => Promise<void> }) => {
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
      <p className="text-text-secondary mt-2 text-sm">Укажите доступный остаток и цену каждого магазина. Общая цена используется, пока отдельная цена не задана.</p>
      {error ? (
        <div className="mt-4 text-sm" role="alert">
          <p className="text-error">{error}</p>
          <button type="button" className="mt-2 underline" onClick={() => setAttempt((value) => value + 1)}>Повторить</button>
        </div>
      ) : stores === null ? (
        <div className="bg-bg-secondary mt-4 h-32 animate-pulse rounded-lg" aria-label="Загрузка магазинов" />
      ) : stores.length === 0 ? (
        <p className="text-text-secondary mt-4 text-sm">Добавьте действующий магазин в настройках доставки.</p>
      ) : (
        <div className="mt-5 space-y-4">
          {stores.map((store) => <StoreForm canUpdate={canUpdate} key={store.store_id} productId={productId} store={store} onSaved={onSaved} />)}
        </div>
      )}
    </section>
  );
};

const StoreForm = ({ canUpdate, productId, store, onSaved }: { canUpdate: boolean; productId: number; store: AdminProductStoreResponse; onSaved: (() => Promise<void>) | undefined }) => {
  const [savedStore, setSavedStore] = useState(store);
  const changes = useFormChanges(savedStore);
  const [useBasePrice, setUseBasePrice] = useState(store.uses_base_price);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputClass = "border-border mt-1 h-11 w-full rounded-lg border bg-transparent px-3 text-sm disabled:opacity-50";

  const save = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const changes = buildStoreUpdate(new FormData(event.currentTarget), savedStore, useBasePrice);
    setError(null);
    if (!Object.keys(changes).length) {
      setMessage("Нет изменений");
      return;
    }
    setIsSaving(true);
    setMessage(null);
    try {
      const response = await adminProductApi.updateStore(productId, store.store_id, changes, getStoredAdminAccessToken());
      setSavedStore(response);
      setUseBasePrice(response.uses_base_price);
      setMessage("Сохранено");
      try {
        await onSaved?.();
      } catch {
        setError("Изменения сохранены. Обновите страницу, чтобы увидеть общий остаток.");
      }
    } catch (reason: unknown) {
      setError(getAdminErrorMessage(reason, "Не удалось сохранить"));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form {...changes.bindings} className="border-border rounded-lg border p-4" onSubmit={(event) => { void save(event); }}>
      <h3 className="font-semibold">{store.store_name}</h3>
      <p className="text-text-secondary mt-1 text-sm">{store.address}</p>
      <fieldset disabled={isSaving || !canUpdate} className="mt-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={useBasePrice} onChange={(event) => setUseBasePrice(event.target.checked)} />
          Использовать общую цену
        </label>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <label className="text-sm">Доступный остаток
            <input key={savedStore.stock_quantity} className={inputClass} type="number" name="stock_quantity" min="0" step="0.001" required defaultValue={Number(savedStore.stock_quantity)} />
          </label>
          <label className="text-sm">Цена, ₽
            <input key={savedStore.price} className={inputClass} type="number" name="price" min="0" step="0.01" required={!useBasePrice} disabled={useBasePrice} defaultValue={Number(savedStore.price)} />
          </label>
          <label className="text-sm">Цена до скидки, ₽
            <input key={savedStore.old_price ?? "base"} className={inputClass} type="number" name="old_price" min="0" step="0.01" disabled={useBasePrice} defaultValue={savedStore.old_price !== null ? Number(savedStore.old_price) : ""} />
          </label>
        </div>
        <p className="text-text-muted mt-2 text-xs">В резерве: {Number(savedStore.reserved_quantity)}</p>
        <button disabled={!changes.changed && useBasePrice === savedStore.uses_base_price} type="submit" className="bg-accent-primary text-accent-contrast mt-4 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50">{isSaving ? "Сохраняем…" : "Сохранить магазин"}</button>
      </fieldset>
      {message && <p role="status" className="mt-2 text-sm text-emerald-600">{message}</p>}
      {error && <p role="alert" className="text-error mt-2 text-sm">{error}</p>}
    </form>
  );
};
