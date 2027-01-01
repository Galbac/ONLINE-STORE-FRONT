"use client";

import { useState } from "react";
import { Check, Copy, PhoneCall } from "lucide-react";

function DestinationRow({ number, backup = false }: { number: string; backup?: boolean }) {
  const [copied, setCopied] = useState<boolean>();
  const label = number.replace(/^\+?7(\d{3})(\d{3})(\d{2})(\d{2})$/, "+7 $1 $2-$3-$4");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(number);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="py-3">
      <div className="flex flex-wrap items-center gap-1">
        <div className="min-w-0 flex-auto basis-36">
          <p className="text-xs text-slate-600">{backup ? "Запасной номер" : "Номер для звонка"}</p>
          <p className="mt-1 break-words text-base font-bold tabular-nums select-all sm:text-lg">{label}</p>
        </div>
        <div className="ml-auto flex gap-1">
          <button
            type="button"
            aria-label={backup ? "Скопировать запасной номер" : "Скопировать номер"}
            onClick={copy}
            className="grid size-11 shrink-0 place-items-center rounded-full text-slate-600 hover:bg-slate-100"
          >
            {copied ? <Check size={18} className="text-emerald-700" /> : <Copy size={18} />}
          </button>
          <a
            aria-label={"Позвонить на " + label}
            className="grid size-11 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
            href={"tel:" + number}
          >
            <PhoneCall size={19} />
          </a>
        </div>
      </div>
      {copied !== undefined && (
        <p role="status" className="mt-2 text-sm text-slate-600">
          {copied ? "Номер скопирован" : "Выделите номер и скопируйте его вручную."}
        </p>
      )}
    </div>
  );
}

export function CallDestination({ number, backup }: { number: string; backup?: string | null | undefined }) {
  const valid = /^\+?[1-9][0-9]{6,14}$/;
  if (!valid.test(number)) return <p role="alert">Номер недоступен. Запросите новый номер.</p>;
  return (
    <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white px-3 text-left">
      <DestinationRow key={number} number={number} />
      {backup && valid.test(backup) && backup.replace(/^\+/, "") !== number.replace(/^\+/, "") && (
        <DestinationRow key={backup} number={backup} backup />
      )}
    </div>
  );
}
