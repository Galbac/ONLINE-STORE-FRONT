"use client";

import { useState } from "react";
import { createRoot } from "react-dom/client";
import { adminApiClient, API_ENDPOINTS, getStoredAdminAccessToken } from "@/shared/api";
import { decimalInputProps } from "@/shared/lib/decimal-input";
import { toPriceFormat } from "@/shared/lib/format";
import { Thumbnail } from "@/shared/ui/thumbnail/Thumbnail";
import { calculateWeight, type PackingSlip, type Weighing } from "../model/weight";

type Order = {
  id: number;
  order_number: string;
  payment_method?: string | null;
  payment_status?: string | null;
  final_price: string | number;
};

function WeighOrderDialog({ slip, paid, onDelivery, finish }: {
  slip: PackingSlip;
  paid: boolean;
  onDelivery: boolean;
  finish: (result: Weighing | null) => void;
}) {
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [editing, setEditing] = useState<number | null>(null);
  const [review, setReview] = useState(false);
  const { valid, errors, total, difference, weights } = calculateWeight(slip, draft);

  const showError = editing === null || Object.keys(errors).some(id => Number(id) !== editing);
  const totalLabel = onDelivery ? "К оплате при получении" : paid ? "Итого за заказ" : "К списанию из резерва";
  const differenceLabel = onDelivery ? "Сумма уменьшилась на" : paid ? "К возврату покупателю" : "Не спишется с карты";
  const confirmation = onDelivery
    ? "Примите оплату при выдаче заказа."
    : paid
      ? difference > 0 ? "После подтверждения оформим возврат разницы." : "Заказ уже оплачен. Дополнительного списания нет."
      : "После подтверждения спишем итоговую сумму.";

  return (
    <form className="flex max-h-[90dvh] flex-col [@media(max-height:460px)]:block [@media(max-height:460px)]:overflow-y-auto" onSubmit={event => {
      event.preventDefault();
      if (!valid) return;
      if (!review) return setReview(true);
      finish(Object.keys(weights).length ? { weights } : {});
    }}>
      <header className="px-5 pt-5 pb-3">
        <p className="text-xs font-bold text-emerald-700">Сборка · №{slip.order_number}</p>
        <h2 className="mt-1 text-xl font-extrabold">{review ? "Проверить итог" : "Фактический вес"}</h2>
      </header>
      <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain px-5 py-2 [@media(max-height:460px)]:overflow-visible">
        {slip.items.map(item => (
          <div key={item.id} className="rounded-2xl border border-slate-200 p-3">
            <div className="flex items-center gap-3">
              {item.preview_image_url && (
                <span className="size-12 shrink-0 overflow-hidden rounded-xl">
                  <Thumbnail src={item.preview_image_url} size={48} fit="contain">{null}</Thumbnail>
                </span>
              )}
              <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
                <p className="font-bold">{item.name}</p>
                <p className="text-slate-600">{toPriceFormat(item.price)} / кг{item.article ? ` · ${item.article}` : ""}</p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-slate-600">Заказано {Number(item.quantity).toLocaleString("ru-RU")} кг</span>
              {review ? (
                <strong>Собрано {Number(weights[item.id] ?? item.quantity).toLocaleString("ru-RU")} кг</strong>
              ) : (
                <label className="flex items-center gap-2 font-bold">
                  <input
                    {...decimalInputProps(3)} required min="0.001" max={item.quantity}
                    value={draft[item.id] ?? String(Number(item.quantity))}
                    aria-label={`Вес в кг · ${item.name}`}
                    aria-invalid={editing !== item.id && !!errors[item.id]}
                    aria-describedby={editing !== item.id && errors[item.id] ? `weight-error-${item.id}` : undefined}
                    onFocus={event => { setEditing(item.id); event.target.select(); }}
                    onBlur={() => setEditing(null)}
                    onChange={event => setDraft({ ...draft, [item.id]: event.currentTarget.value })}
                    className="min-h-11 w-24 rounded-xl border border-slate-300 bg-slate-50 px-2 text-right text-base outline-emerald-700 aria-invalid:border-rose-600"
                  />
                  кг
                </label>
              )}
            </div>
            {editing !== item.id && errors[item.id] && <p role="alert" className="mt-2 text-sm text-rose-700" id={`weight-error-${item.id}`}>{errors[item.id]}</p>}
          </div>
        ))}
      </div>
      <footer className="space-y-4 p-5 pt-3">
        <div aria-live="polite" className={`rounded-2xl px-4 py-3 text-sm ${valid ? "bg-emerald-50 text-emerald-950" : showError ? "bg-rose-50" : "bg-slate-50"}`}>
          {valid ? (
            <>
              <p className="flex flex-wrap items-center justify-between gap-1 font-bold">
                {totalLabel} <span className="text-xl">{toPriceFormat(total)}</span>
              </p>
              {difference > 0 && (
                <p>{differenceLabel}{onDelivery ? " " : " · "}<b>{toPriceFormat(difference)}</b></p>
              )}
              {review && <p className="mt-1">{confirmation}</p>}
            </>
          ) : !showError ? <p>Введите вес товара</p> : <p className="text-rose-700">{Object.keys(errors).length ? "Проверьте вес товаров." : "Сумма за товары после скидок должна быть больше нуля."}</p>}
        </div>
        <div className="flex gap-2 text-sm font-bold">
          <button type="button" className="min-h-12 rounded-xl bg-slate-100 px-4" onClick={() => review ? setReview(false) : finish(null)}>
            {review ? "Изменить" : "Отмена"}
          </button>
          <button key={String(review)} type="submit" disabled={!valid} className="min-h-12 flex-1 rounded-xl bg-emerald-700 px-3 text-white disabled:opacity-50">
            {review ? "Завершить сборку" : "Проверить итог"}
          </button>
        </div>
      </footer>
    </form>
  );
}

export async function requestAssemblyWeights(order: Order, token: string | null): Promise<Weighing | null> {
  const onDelivery = order.payment_method === "on_delivery" && order.payment_status === "unpaid";
  if (!onDelivery && order.payment_method !== "online" && order.payment_method !== "sbp") return {};
  if (!token) return null;
  const path = location.href;
  const current = () => token === getStoredAdminAccessToken() && path === location.href;
  const slip = await adminApiClient.get<PackingSlip>(
    API_ENDPOINTS.ADMIN.ORDER_PRINT(order.id), { format: "json" }, { Authorization: `Bearer ${token}` },
  );
  if (!current()) return null;
  if (slip.order_number !== order.order_number || Number(slip.final_price) !== Number(order.final_price)) {
    throw new Error("Заказ изменился. Обновите данные перед завершением сборки.");
  }
  if (!onDelivery && slip.payment_provider !== "tbank") return {};
  const items = slip.items.filter(item => item.product_type === "weight");
  if (!items.length) return {};

  const dialog = document.createElement("dialog");
  dialog.className = "m-auto w-[min(94vw,29rem)] rounded-3xl bg-white text-slate-900 shadow-xl backdrop:bg-slate-950/45";
  dialog.setAttribute("aria-label", `Фактический вес · №${order.order_number}`);
  document.body.append(dialog);
  const root = createRoot(dialog);
  return new Promise(resolve => {
    let result: Weighing | null = null;
    const close = () => dialog.close();
    window.addEventListener("popstate", close);
    dialog.onclose = () => {
      window.removeEventListener("popstate", close);
      root.unmount();
      dialog.remove();
      resolve(current() ? result : null);
    };
    root.render(<WeighOrderDialog slip={{ ...slip, items }} onDelivery={onDelivery} paid={order.payment_status === "paid"} finish={value => {
      result = value;
      close();
    }} />);
    dialog.showModal();
  });
}
