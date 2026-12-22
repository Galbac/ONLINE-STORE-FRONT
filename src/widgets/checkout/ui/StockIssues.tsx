import Link from "next/link";
import { AlertCircle, ArrowUpRight, Trash2 } from "lucide-react";
import { cn, ROUTES } from "@/shared/config";
import type { StockIssue } from "../stockIssues";

interface StockIssuesProps {
  issues: StockIssue[];
  busy: boolean;
  onChange: (itemId: number, quantity: number | null) => void;
}

export function StockIssues({ issues, busy, onChange }: StockIssuesProps) {
  return (
    <section
      id="checkout-stock"
      role="alert"
      tabIndex={-1}
      className="scroll-mt-[var(--store-header-height)] space-y-3 outline-none"
    >
      {issues.map(({ item, available, suggested, reason }) => {
        const amount = (quantity: number | string) =>
          Number(quantity).toLocaleString("ru-RU") + " " + item.unit;
        return (
          <div
            key={item.id}
            className={cn(
              "rounded-2xl border p-4 text-sm",
              available === 0
                ? "border-rose-200 bg-rose-50 text-rose-950"
                : "border-amber-200 bg-amber-50 text-amber-950",
            )}
          >
            <h3 className="flex items-start gap-2 font-bold">
              <AlertCircle size={18} aria-hidden className="mt-0.5 shrink-0" />
              <span className="min-w-0 break-words">{item.name}</span>
            </h3>
            {available === 0 ? (
              <p className="mt-2">Товар закончился в выбранном магазине.</p>
            ) : available === null || available >= Number(item.quantity) ? (
              <p className="mt-2">{reason || "Товар сейчас недоступен."}</p>
            ) : (
              <>
                <p className="mt-2">
                  В корзине <strong>{amount(item.quantity)}</strong>. В магазине осталось{" "}
                  <strong>{amount(available)}</strong>.
                </p>
                {suggested === null && (
                  <p className="mt-1">
                    Минимальный заказ — {amount(item.min_quantity ?? item.quantity_step ?? 1)}.
                  </p>
                )}
              </>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-bold">
              {suggested !== null ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onChange(item.id, suggested)}
                  className="min-h-11 rounded-xl bg-emerald-700 px-3 text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  Изменить на {amount(suggested)}
                </button>
              ) : (
                <Link
                  href={ROUTES.CATALOG}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-emerald-700 px-3 text-white hover:bg-emerald-800"
                >
                  Выбрать другой товар <ArrowUpRight aria-hidden size={15} />
                  <span className="sr-only">в новой вкладке</span>
                </Link>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => onChange(item.id, null)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                <Trash2 aria-hidden size={14} /> Удалить{" "}
                <span className="sr-only">{item.name}</span>
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
