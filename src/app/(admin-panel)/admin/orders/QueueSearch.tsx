"use client";

import { Search, X } from "lucide-react";
import { useRef } from "react";

interface Props {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}

export function QueueSearch({ value, disabled, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div role="search" className="flex min-w-0 items-center gap-2 rounded-2xl bg-white px-3 ring-1 ring-border focus-within:ring-accent-primary">
      <Search size={18} aria-hidden className="shrink-0 text-text-secondary" />
      <input ref={input} value={value} type="search" enterKeyHint="search" maxLength={100} disabled={disabled}
        className="h-12 min-w-0 flex-1 bg-transparent text-base focus-visible:outline-none [&::-webkit-search-cancel-button]:hidden"
        placeholder="Заказ, имя или телефон" aria-label="Поиск в очереди"
        onChange={event => onChange(event.target.value)}
      />
      {value && (
        <button type="button" disabled={disabled} aria-label="Очистить поиск в очереди"
          className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-text-secondary hover:bg-bg-secondary"
          onClick={() => { onChange(""); input.current?.focus(); }}>
          <X size={18} />
        </button>
      )}
    </div>
  );
}

export function OrderSchedule({ order }: { order: {
  delivery_date?: string | null;
  delivery_time_slot_label?: string | null;
  delivery_type: string;
  items_count?: number | null;
} }) {
  const day = order.delivery_date?.split("-").reverse().join(".");
  return (
    <div className="mt-1.5 flex flex-wrap gap-x-2 gap-y-1 text-sm font-semibold text-text-secondary">
      <span>{order.delivery_type === "pickup" ? "Самовывоз" : "Доставка"}</span>
      {day && <time dateTime={order.delivery_date ?? undefined}>{day}</time>}
      {order.delivery_time_slot_label && <span>{order.delivery_time_slot_label}</span>}
      {order.items_count != null && order.items_count > 0 && <span>· Позиций {order.items_count}</span>}
    </div>
  );
}
