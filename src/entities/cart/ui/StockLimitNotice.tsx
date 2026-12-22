import { Info } from "lucide-react";

export function StockLimitNotice({ text }: { text: string }) {
  return (
    <span
      role="status"
      className="inline-flex max-w-full items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[11px] leading-4 font-semibold text-amber-900 ring-1 ring-amber-200 ring-inset"
    >
      <Info aria-hidden size={14} className="shrink-0 text-amber-700" />
      {text}
    </span>
  );
}
