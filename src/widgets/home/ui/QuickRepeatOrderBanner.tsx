"use client";

import { useState, useTransition } from "react";
import { ArrowRight, RotateCcw } from "lucide-react";
import { formatRepeatOrderMessage, orderApi, type OrderShortResponse } from "@/entities/order";
import { getStoredAccessToken } from "@/shared/ui";
import { useCartStore } from "@/entities/cart";
import { useStoreBranch } from "@/entities/delivery";
import { toPriceFormat } from "@/shared/lib/format";
import { openCartDrawer } from "@/widgets/cart-drawer";
import { extractErrorMessage } from "@/shared/api";

export const QuickRepeatOrderBanner = ({ lastOrder }: { lastOrder: OrderShortResponse | null }) => {
  const [isPending, startTransition] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!lastOrder) return null;

  const handleRepeat = (event: React.MouseEvent<HTMLButtonElement>) => {
    const trigger = event.currentTarget;
    const token = getStoredAccessToken();
    if (!token) return;

    if (typeof window !== "undefined" && "vibrate" in navigator) {
      try {
        navigator.vibrate(15);
      } catch (_) {}
    }

    startTransition(async () => {
      setErrorMessage(null);
      try {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const previous = useCartStore.getState().cart;
        const response = await orderApi.repeatProfile(lastOrder.id, { replace_cart: false }, token);
        if (storeId !== useStoreBranch.getState().selectedStore?.id) return;
        useCartStore.getState().setCart(response.cart, previous);
        openCartDrawer(trigger, response.warnings.length ? formatRepeatOrderMessage(response) : undefined);
      } catch (error) {
        setErrorMessage(extractErrorMessage(error, "Не удалось повторить заказ. Попробуйте снова."));
      }
    });
  };

  let formattedDate = "";
  try {
    formattedDate = new Intl.DateTimeFormat("ru-RU", {
      day: "numeric",
      month: "short",
      timeZone: "Europe/Moscow",
    }).format(new Date(lastOrder.created_at));
  } catch {
    formattedDate = "";
  }

  return (
    <section className="mb-6 overflow-hidden rounded-3xl border border-emerald-200/80 bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-emerald-500/10 p-4 sm:p-5 shadow-xs">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md shadow-emerald-700/20">
            <RotateCcw size={20} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-xs sm:text-sm font-extrabold text-slate-900 leading-tight">
                Повторить прошлый заказ
              </h2>
              {formattedDate ? (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  от {formattedDate}
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-[11px] sm:text-xs text-slate-500">
              Заказ {lastOrder.order_number} • Итого:{" "}
              <span className="font-bold text-slate-800">{toPriceFormat(lastOrder.final_price)}</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={isPending}
          onClick={handleRepeat}
          className="inline-flex h-9 sm:h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white shadow-sm shadow-emerald-700/20 hover:bg-emerald-700 active:scale-95 transition cursor-pointer self-start sm:self-auto"
        >
          <span>{isPending ? "Добавляем..." : "Повторить в 1 клик"}</span>
          <ArrowRight size={14} />
        </button>
      </div>
      {errorMessage ? <p role="alert" className="mt-3 text-sm font-medium text-rose-700">{errorMessage}</p> : null}
    </section>
  );
};
