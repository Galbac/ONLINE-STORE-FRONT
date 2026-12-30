import { toPriceFormat } from "@/shared/lib/format";

import type { RefundSummary } from "../types";

const refundDate = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow",
});

const labels: Record<string, string> = {
  succeeded: "Возвращено",
  pending: "В обработке",
  failed: "Возврат не прошёл",
  cancelled: "Возврат отменён",
  canceled: "Возврат отменён",
};

export const RefundHistory = ({ payment }: {
  payment: { amount: string | number; refunds?: RefundSummary[] } | null | undefined;
}) => {
  if (!payment?.refunds?.length) return null;

  const paid = Math.round(Number(payment.amount) * 100);
  const returned = payment.refunds.reduce((sum, entry) =>
    entry.status === "succeeded" ? sum + Math.round(Number(entry.amount) * 100) : sum, 0);

  return (
    <section aria-label="История возвратов" className="space-y-3 rounded-2xl bg-bg-secondary p-4 text-sm">
      <h3 className="font-bold text-text-primary">Возвраты</h3>
      {returned > 0 && paid >= returned && (
        <div className="flex flex-wrap justify-between gap-x-2 text-text-secondary">
          <span>Списано до возвратов</span>
          <span className="tabular-nums">{toPriceFormat(paid / 100)}</span>
        </div>
      )}
      {payment.refunds.map(({ id, amount, status, created_at }) => {
        const date = new Date(created_at);
        return (
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1" key={id}>
            <div>
              <div className="font-medium">{labels[status] ?? "Уточняем статус"}</div>
              {Number.isFinite(date.valueOf()) && (
                <time className="mt-0.5 block text-xs text-text-secondary" dateTime={created_at}>{refundDate.format(date)}</time>
              )}
            </div>
            <strong className="tabular-nums">{toPriceFormat(amount)}</strong>
          </div>
        );
      })}
      {returned > 0 && paid >= returned && (
        <div className="flex flex-wrap justify-between gap-2 border-t border-border pt-3 font-bold">
          <span>Итог после возвратов</span>
          <span className="tabular-nums">{toPriceFormat((paid - returned) / 100)}</span>
        </div>
      )}
    </section>
  );
};
