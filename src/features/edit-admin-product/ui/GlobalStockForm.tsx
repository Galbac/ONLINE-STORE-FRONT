"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { useRef, useState } from "react";
import { adminProductApi, type AdminProductDetailResponse } from "@/entities/admin-product";
import { getAdminErrorMessage, getStoredAdminAccessToken } from "@/shared/api";
import { decimalInputProps } from "@/shared/lib/decimal-input";
import { useUnsavedChanges } from "@/shared/lib/useUnsavedChanges";

interface Props {
  product: AdminProductDetailResponse;
  onSaved: () => Promise<void>;
}

export function GlobalStockForm({ product, onSaved }: Props) {
  const form = useRef<HTMLFormElement>(null);
  const current = Number(product.stock_quantity);
  const [draft, setDraft] = useState<{ base: number; value: string } | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const value = draft?.value ?? String(current);
  const stale = draft !== null && draft.base !== current;
  const changed = value === "" || Number(value) !== current;
  const piece = product.product_type === "piece";

  const save = async () => {
    if (saving || stale || !changed || !form.current?.reportValidity()) return false;
    if (piece && !Number.isInteger(Number(value))) {
      setError("Укажите целое количество для штучного товара.");
      return false;
    }
    setSaving(true);
    setError("");
    try {
      const saved = await adminProductApi.updateStock(product.id, {
        stock_quantity: value,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      }, getStoredAdminAccessToken());
      setDraft(null);
      setReason("");
      setMessage(`Общий остаток сохранён · ${Number(saved.stock_quantity).toLocaleString("ru-RU")} ${product.unit}`);
      try {
        await onSaved();
      } catch {
        setError("Остаток сохранён. Обновите страницу, чтобы получить актуальные данные.");
      }
      return true;
    } catch (e) {
      setError(getAdminErrorMessage(e, "Не удалось сохранить общий остаток."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  useUnsavedChanges(changed, save);

  return (
    <form ref={form} className="mt-4 rounded-2xl border border-border bg-bg-secondary p-4"
      onSubmit={event => { event.preventDefault(); void save(); }}>
      <h3 className="font-bold">Общий остаток</h3>
      <p className="mt-1 text-sm text-text-secondary">
        Сейчас общий остаток {current.toLocaleString("ru-RU")} {product.unit}. Для продажи укажите остаток в магазине.
        После этого общий остаток будет рассчитываться автоматически.
      </p>
      <fieldset disabled={saving} className="mt-3 flex min-w-0 flex-wrap items-end gap-3">
        <label className="w-full text-sm sm:w-36">
          Количество, {product.unit}
          <input {...decimalInputProps(3)} required min="0" max="999999999.999" inputMode={piece ? "numeric" : "decimal"}
            className="mt-1 h-11 w-full rounded-lg border border-border bg-bg-primary px-3 text-base"
            value={value} onChange={event => {
              setDraft(event.target.value === String(current) ? null : { base: draft?.base ?? current, value: event.target.value });
              setError("");
              setMessage("");
            }} />
        </label>
        <label className="min-w-0 flex-auto text-sm">
          Причина изменения
          <input maxLength={500} placeholder="Необязательно"
            className="mt-1 h-11 w-full rounded-lg border border-border bg-bg-primary px-3 text-base"
            value={reason} onChange={event => setReason(event.target.value)} />
        </label>
        <ReadySubmit type="submit" disabled={!changed || stale}
          className="min-h-11 w-full rounded-xl bg-accent-primary px-4 text-sm font-bold text-accent-contrast disabled:opacity-50 sm:w-auto">
          {saving ? "Сохраняем…" : "Сохранить общий остаток"}
        </ReadySubmit>
      </fieldset>
      {stale && <p role="alert" className="mt-3 text-sm">
        Остаток изменился. Сейчас {current.toLocaleString("ru-RU")} {product.unit}.{" "}
        <button type="button" className="underline" onClick={() => setDraft(null)}>Загрузить актуальное значение</button>
      </p>}
      {error && <p role="alert" className="mt-3 text-sm text-error">{error}</p>}
      {message && <p role="status" className="mt-3 text-sm">{message}</p>}
    </form>
  );
}
