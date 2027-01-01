"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { decimalInputProps } from "@/shared/lib/decimal-input";
import { useUnsavedChanges } from "@/shared/lib/useUnsavedChanges";
import { MapPin, Save, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { adminProductApi, type AdminProductDetailResponse, type AdminProductStoreResponse } from "@/entities/admin-product";
import { getAdminErrorMessage, getStoredAdminAccessToken } from "@/shared/api";
import { toPriceFormat } from "@/shared/lib/format";
import { GlobalStockForm } from "./GlobalStockForm";
import { buildStoreRows, type StoreDraft } from "../model/buildStoreUpdate";

interface StoresProps {
  canUpdate: boolean;
  product: AdminProductDetailResponse;
  onSaved: () => Promise<void>;
}

export const AdminProductStores = ({ canUpdate, canUpdateStock, product, onSaved }: StoresProps & { canUpdateStock: boolean }) => {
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
    <section id="store-availability" tabIndex={-1} className="border-border bg-bg-primary rounded-lg border p-4 shadow-soft sm:p-6">
      <h2 className="text-lg font-bold">Цены и остатки по магазинам</h2>
      <p className="text-text-secondary mt-2 text-sm">
        {canUpdate ? "Укажите доступный остаток в каждом магазине. Для отдельной цены отключите общую." : "Доступные остатки, резервы и цены в каталоге."}
      </p>
      {product.has_store_stock === false && canUpdateStock ? (
        <GlobalStockForm product={product} onSaved={onSaved} />
      ) : product.has_store_stock === true ? (
        <p className="mt-2 text-sm text-text-secondary">Общий остаток рассчитывается по сумме остатков всех магазинов.</p>
      ) : null}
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
  const [query, setQuery] = useState("");
  const [editingPrice, setEditingPrice] = useState<number | null>(null);
  const term = query.trim().toLocaleLowerCase("ru");
  const visible = rows.filter(({ draft, changes }) =>
    !term || Object.keys(changes).length > 0 || errors[draft.store_id] ||
    `${draft.store_name} ${draft.address}`.toLocaleLowerCase("ru").includes(term),
  );

  const edit = (id: number, patch: StoreDraft) => {
    setDrafts(previous => ({ ...previous, [id]: { ...previous[id], ...patch } }));
    setErrors(previous => ({ ...previous, [id]: "" }));
    setMessage(null);
  };

  const focusFirstError = useRef(false);
  useEffect(() => {
    if (!focusFirstError.current || isSaving) return;
    focusFirstError.current = false;
    const alert = form.current?.querySelector<HTMLElement>('[role="alert"]');
    alert?.focus({ preventScroll: true });
    alert?.scrollIntoView({ block: "center" });
  }, [errors, isSaving]);

  const priceErrors: Record<number, string> = {};
  for (const { draft, changes } of updates) {
    if (draft.uses_base_price || !("price" in changes || "old_price" in changes)) continue;
    if (draft.old_price && Number(draft.old_price) <= Number(draft.price)) {
      priceErrors[draft.store_id] = "Цена до скидки должна быть выше текущей. Если скидки нет, оставьте поле пустым.";
    }
  }

  const save = async () => {
    if (!canUpdate || isSaving || !form.current?.reportValidity()) return false;
    if (!updates.length) return true;
    if (Object.keys(priceErrors).length) {
      focusFirstError.current = true;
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
      focusFirstError.current = Object.keys(failures).length > 0;
      setErrors(failures);
      const success = results.size === updates.length;
      if (results.size) {
        setSaved(saved.map(store => results.get(store.store_id) ?? store));
        setDrafts(Object.fromEntries(Object.entries(drafts).filter(([id]) => !results.has(Number(id)))));
        setMessage(success ? "Цены и остатки сохранены" : `Сохранено магазинов: ${results.size} из ${updates.length}.`);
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

  useUnsavedChanges(canUpdate && updates.length > 0, save);

  return (
    <form ref={form} className="mt-5 space-y-4" onSubmit={event => { event.preventDefault(); void save(); }}>
      {rows.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <div role="search" className="flex min-h-12 min-w-0 flex-auto items-center gap-2 rounded-2xl bg-bg-secondary px-3 sm:max-w-md">
            <Search size={18} className="shrink-0 text-text-secondary" />
            <input type="search" aria-label="Поиск магазина по названию или адресу" placeholder="Магазин или адрес"
              className="min-w-0 flex-1 bg-transparent py-2 text-base [&::-webkit-search-cancel-button]:hidden"
              value={query} onChange={event => setQuery(event.target.value)}
              onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }}
            />
            {query && <button type="button" className="grid size-11 place-items-center" aria-label="Очистить поиск магазина" onClick={() => setQuery("")}>
              <X size={17} />
            </button>}
          </div>
          <span className="text-sm text-text-secondary" role="status">
            {visible.length ? `Показано ${visible.length} из ${rows.length}` : "Магазины не найдены"}
            {term && updates.length > 0 && " · с учётом изменённых"}
          </span>
        </div>
      )}
      {visible.map(({ draft, changes }) => (
        <StoreFields
          key={draft.store_id}
          store={draft}
          priceEdited={"price" in changes || "old_price" in changes}
          changed={Object.keys(changes).length > 0}
          disabled={isSaving || !canUpdate}
          error={errors[draft.store_id] || (editingPrice !== draft.store_id ? priceErrors[draft.store_id] : undefined)}
          onPriceFocus={focused => setEditingPrice(focused ? draft.store_id : null)}
          onChange={patch => edit(draft.store_id, patch)}
        />
      ))}
      {canUpdate && <div className="shift-store-save flex flex-wrap items-center gap-3">
        <ReadySubmit
          type="submit"
          disabled={!canUpdate || isSaving || !updates.length || Object.keys(priceErrors).length > 0}
          className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:opacity-60 sm:w-auto"
        >
          <Save size={18} />
          {isSaving ? "Сохраняем…" : "Сохранить цены и остатки"}
        </ReadySubmit>
        {updates.length > 0 && <span className="text-xs font-semibold">Изменено магазинов — {updates.length}</span>}
        {message && <p role="status" className="text-text-secondary text-sm">{message}</p>}
      </div>}
    </form>
  );
};

const StoreFields = ({ store, changed, priceEdited, disabled, error, onPriceFocus, onChange }: {
  priceEdited: boolean;
  onPriceFocus: (focused: boolean) => void;
  changed: boolean;
  store: AdminProductStoreResponse;
  disabled: boolean;
  error: string | undefined;
  onChange: (patch: StoreDraft) => void;
}) => {
  const priceFocus = { onFocus: () => onPriceFocus(true), onBlur: () => onPriceFocus(false) };
  const inputClass = "border-border mt-1 h-11 w-full rounded-lg border bg-transparent px-3 text-sm disabled:opacity-50";

  return (
    <fieldset disabled={disabled} className="shift-stock-row min-w-0 rounded-2xl border border-border p-4" data-changed={changed}>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h3 className="font-bold [overflow-wrap:anywhere]">{store.store_name}</h3>
        {changed && <span className="text-accent-hover text-xs font-bold">Не сохранено</span>}
      </div>
      <p className="text-text-secondary mt-1 flex items-center gap-1.5 text-sm"><MapPin size={15} className="shrink-0" />{store.address}</p>
      <label className="mt-2 flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={store.uses_base_price} onChange={event => onChange({ uses_base_price: event.target.checked })} />
        Использовать общую цену
      </label>
      <div className="mt-1 grid items-end gap-3 sm:grid-cols-3">
        <label className="text-sm">Доступный остаток
          <input className={inputClass} {...decimalInputProps(3)} name="stock_quantity" min="0" required
            value={store.stock_quantity} onChange={event => onChange({ stock_quantity: event.target.value })} />
        </label>
        <label className="text-sm">Цена, ₽
          <input className={inputClass} {...decimalInputProps()} name="price" {...priceFocus} min="0" required={!store.uses_base_price}
            disabled={store.uses_base_price} value={store.price} onChange={event => onChange({ price: event.target.value })} />
        </label>
        <label className="text-sm">Цена до скидки, ₽
          <input className={inputClass} {...decimalInputProps()} name="old_price" {...priceFocus} min="0" disabled={store.uses_base_price}
            value={store.old_price ?? ""} onChange={event => onChange({ old_price: event.target.value || null })} />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border pt-3 text-sm">
        <p className="text-text-secondary">В резерве: {Number(store.reserved_quantity).toLocaleString("ru-RU")}</p>
        {priceEdited ? (
          <span className="text-text-secondary">Цена в каталоге обновится после сохранения</span>
        ) : store.customer_price != null && (
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-text-secondary">Цена в каталоге</span>
            <strong className="text-base tabular-nums">{toPriceFormat(store.customer_price)}</strong>
            {Number(store.customer_price) < Number(store.price) &&
              <span className="rounded-full bg-accent-light px-2 py-1 text-xs font-bold text-accent-hover">С учётом акции</span>}
          </p>
        )}
      </div>
      {error && <p role="alert" tabIndex={-1} className="text-error mt-2 text-sm">{error}</p>}
    </fieldset>
  );
};
