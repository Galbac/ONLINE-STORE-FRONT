"use client";

import { useEffect, useState } from "react";
import { ChevronRight, MapPin, Plus } from "lucide-react";
import type { ProfileAddressShortResponse } from "@/entities/profile";
import { formatAddress } from "../addressBook";
import { AddressBook } from "./AddressBook";

interface Props {
  initialAddress: ProfileAddressShortResponse | null;
  initialCount: number;
}

export function ProfileAddressCard({ initialAddress, initialCount }: Props) {
  const [summary, setSummary] = useState({ primary: initialAddress, count: initialCount });
  const [mode, setMode] = useState<"add" | "list" | null>(null);
  useEffect(() => {
    setSummary({ primary: initialAddress, count: initialCount });
  }, [initialAddress, initialCount]);
  const { primary, count } = summary;

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("addresses") !== "1") return;
    setMode("list");
    url.searchParams.delete("addresses");
    window.history.replaceState(window.history.state, "", url);
  }, []);

  return (
    <section
      aria-label="Мои адреса"
      className="rounded-2xl border border-slate-200 bg-white px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <MapPin size={17} className="text-emerald-700" />
          Мои адреса
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800">
            {count}
          </span>
        </h3>
        {count > 0 && (
          <button
            type="button"
            onClick={() => setMode("list")}
            aria-haspopup="dialog"
            className="inline-flex min-h-10 cursor-pointer items-center text-xs font-semibold text-emerald-700 hover:underline"
          >
            Управлять <ChevronRight size={15} />
          </button>
        )}
      </div>
      {primary ? (
        <div className="mt-1 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center gap-2">
            {primary.title && <strong className="text-sm text-slate-900">{primary.title}</strong>}
            <span className="text-xs font-medium text-slate-500">Основной адрес</span>
          </div>
          <p className="mt-1 text-sm text-slate-800">{formatAddress(primary)}</p>
        </div>
      ) : (
        <p className="mt-2 text-xs text-slate-500">
          {count
            ? "Выберите основной адрес для доставки."
            : "Сохраните адрес, чтобы быстрее оформлять заказы."}
        </p>
      )}
      <button
        type="button"
        onClick={() => setMode("add")}
        aria-haspopup="dialog"
        className="mt-3 inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-emerald-50 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
      >
        <Plus size={16} /> Добавить адрес
      </button>
      {mode && (
        <AddressBook
          mode={mode}
          addressCount={count}
          onClose={() => setMode(null)}
          onChange={(items) =>
            setSummary({
              count: items.length,
              primary: items.find((item) => item.is_default) ?? null,
            })
          }
        />
      )}
    </section>
  );
}
