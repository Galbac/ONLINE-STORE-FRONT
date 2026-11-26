"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info, X } from "lucide-react";
import { deliveryApi, type DeliveryCalculateResponse, type DeliveryOptionsResponse } from "@/entities/delivery";
import { extractErrorMessage } from "@/shared/api";
import { toPriceFormat } from "@/shared/lib/format";

interface DeliveryDetailsProps {
  options: DeliveryOptionsResponse | null;
  initialCity: string;
}

export const KizlyarDeliveryZonesModal = ({ options, initialCity }: DeliveryDetailsProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [city, setCity] = useState(initialCity);
  const [street, setStreet] = useState("");
  const [house, setHouse] = useState("");
  const [amount, setAmount] = useState(options?.delivery.min_order_amount ?? "0");
  const [result, setResult] = useState<DeliveryCalculateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
      if (event.key !== "Tab") return;
      const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href]') ?? []);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first?.focus();
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [isOpen]);

  const calculate = async (event: FormEvent) => {
    event.preventDefault();
    if (isPending) return;
    if (!Number.isFinite(Number(amount)) || Number(amount) < 0) {
      setError("Укажите корректную сумму заказа.");
      return;
    }
    setError(null);
    setResult(null);
    setIsPending(true);
    try {
      setResult(await deliveryApi.calculate({
        delivery_type: "delivery", city: city.trim(), street: street.trim(), house: house.trim(), order_amount: amount,
      }));
    } catch (cause: unknown) {
      setError(extractErrorMessage(cause, "Не удалось рассчитать доставку. Попробуйте ещё раз."));
    } finally {
      setIsPending(false);
    }
  };

  return (
    <>
      <button type="button" onClick={() => { setCity(initialCity); setResult(null); setError(null); setIsOpen(true); }}
        className="mt-1 inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-emerald-700 underline">
        <Info size={13} /> Рассчитать доставку по адресу
      </button>
      {isOpen && typeof document !== "undefined" ? createPortal(
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs" onClick={() => setIsOpen(false)}>
          <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="delivery-calculation-title"
            className="relative max-h-[calc(100dvh-32px)] w-full max-w-lg overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 id="delivery-calculation-title" className="text-base font-extrabold text-slate-900">Расчёт доставки</h3>
                <p className="mt-1 text-xs text-slate-500">Дата и доступный интервал выбираются при оформлении заказа.</p>
              </div>
              <button type="button" aria-label="Закрыть расчёт доставки" onClick={() => setIsOpen(false)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
            </div>
            {options?.delivery.enabled === false ? <p className="mt-4 text-sm text-slate-600">Курьерская доставка сейчас недоступна.</p> : (
              <form onSubmit={calculate} className="mt-4 space-y-3">
                <fieldset disabled={isPending} className="space-y-3">
                  <label className="block text-xs font-semibold text-slate-700">Город<input required value={city} onChange={(event) => setCity(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label>
                  <div className="grid grid-cols-[minmax(0,1fr)_90px] gap-3">
                    <label className="block text-xs font-semibold text-slate-700">Улица<input required value={street} onChange={(event) => setStreet(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label>
                    <label className="block text-xs font-semibold text-slate-700">Дом<input required value={house} onChange={(event) => setHouse(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label>
                  </div>
                  <label className="block text-xs font-semibold text-slate-700">Сумма заказа, ₽<input type="number" min="0" step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label>
                  <button type="submit" className="h-11 rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white disabled:opacity-50">{isPending ? "Рассчитываем…" : "Рассчитать"}</button>
                </fieldset>
              </form>
            )}
            {error ? <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p> : null}
            {result ? <div role="status" className="mt-4 space-y-2 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
              <p>{result.message}</p>
              {result.zone ? <p>Зона: {result.zone.name}</p> : null}
              {result.delivery_price != null ? <p className="font-bold">Стоимость доставки: {toPriceFormat(result.delivery_price)}</p> : null}
              {result.free_delivery_from != null ? <p>Бесплатно от: {toPriceFormat(result.free_delivery_from)}</p> : null}
              {result.min_order_amount != null ? <p>Минимальный заказ: {toPriceFormat(result.min_order_amount)}</p> : null}
            </div> : null}
          </div>
        </div>, document.body,
      ) : null}
    </>
  );
};
