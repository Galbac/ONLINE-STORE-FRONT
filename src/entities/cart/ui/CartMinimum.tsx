import type { ReactNode } from "react";
import { toPriceFormat } from "@/shared/lib/format";
import type { CartResponse } from "../types";

export function CartMinimum({ cart, minimum, children }: {
  cart: CartResponse;
  minimum: string | null | undefined;
  children: ReactNode;
}) {
  const target = Math.round(Number(minimum) * 100);
  const goods = Math.round(Number(cart.final_price) * 100);
  if (!Number.isFinite(target) || !Number.isFinite(goods) || target <= goods || target <= 0 ||
      cart.promo_code_invalid || !cart.items.some(item => item.is_available)) return children;

  return (
    <div className="rounded-2xl bg-emerald-50 px-4 py-3 text-emerald-950">
      <p className="text-sm font-bold" role="status">
        Добавьте ещё на {toPriceFormat((target - goods) / 100)}
      </p>
      <p className="mt-0.5 text-xs text-emerald-800">
        Минимальная сумма заказа — {toPriceFormat(target / 100)}
      </p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white" aria-hidden>
        <div className="h-full rounded-full bg-emerald-600 motion-safe:transition-all"
          style={{ width: Math.max(0, goods / target) * 100 + "%" }} />
      </div>
    </div>
  );
}
