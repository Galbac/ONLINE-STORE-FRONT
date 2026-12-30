"use client";

import { useEffect, useState } from "react";
import { offerStatus, type OfferPeriod } from "@/shared/lib/admin-offer-time";

export function useOfferStatus(offer: OfferPeriod) {
  const { starts_at, ends_at } = offer;
  const [now, setNow] = useState<number>();
  useEffect(() => {
    let timer: number | undefined;
    function refresh() {
      const time = Date.now();
      setNow(time);
      const next = Math.min(...[starts_at, ends_at].map(d => d ? Date.parse(d) : NaN).filter(d => d > time));
      if (Number.isFinite(next)) timer = window.setTimeout(refresh, Math.min(next - time, 2_147_483_647));
    }
    refresh();
    return () => window.clearTimeout(timer);
  }, [starts_at, ends_at]);
  return now === undefined ? (offer.is_active ? "Включено" : "Выключено") : offerStatus(offer, now);
}

export function OfferStatus({ status }: { status: ReturnType<typeof useOfferStatus> }) {
  const color = status === "Действует" ? "bg-emerald-50 text-emerald-800"
    : status === "Запланировано" ? "bg-blue-50 text-blue-800"
    : status === "Лимит исчерпан" ? "bg-amber-50 text-amber-900"
    : "bg-slate-100 text-slate-700";
  return <span className={`inline-flex rounded-full px-3 py-1.5 text-xs font-bold ${color}`}>{status}</span>;
}
