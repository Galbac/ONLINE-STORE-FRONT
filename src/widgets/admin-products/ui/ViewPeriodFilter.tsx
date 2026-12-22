"use client";

import { useRef, useState } from "react";
import { productViewPeriods, type ProductViewPeriod } from "@/entities/admin-product";

const fieldClass =
  "border-border focus:border-accent-primary h-11 w-full min-w-0 rounded-lg border bg-bg-primary px-3 text-sm outline-none transition";

export function ViewPeriodFilter({
  period,
  from,
  to,
}: {
  period: ProductViewPeriod | "";
  from: string;
  to: string;
}) {
  const dates = useRef<HTMLFieldSetElement>(null);
  const end = useRef<HTMLInputElement>(null);
  const [custom, setCustom] = useState(period === "custom");
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());

  return (
    <>
      <label className="min-w-0">
        <span className="mb-2 block text-sm font-bold">Период просмотров</span>
        <select
          name="views_period"
          defaultValue={period}
          className={fieldClass}
          onChange={(event) => {
            const show = event.target.value === "custom";
            // Родитель собирает FormData в этом же событии, до перерисовки полей.
            if (dates.current) dates.current.disabled = !show;
            setCustom(show);
          }}
        >
          {productViewPeriods.map(([value, label]) => (
            <option key={value} value={value === "all" ? "" : value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <fieldset ref={dates} className={custom ? "contents" : "hidden"} disabled={!custom}>
        <label className="min-w-0">
          <span className="mb-2 block text-sm font-bold">Просмотры с</span>
          <input
            name="views_from"
            type="date"
            defaultValue={from || today}
            max={today}
            className={fieldClass}
            onChange={(event) => {
              const input = event.target;
              if (!input.value || input.value > today) input.value = today;
              if (end.current) {
                end.current.min = input.value;
                if (end.current.value < input.value) end.current.value = "";
              }
            }}
          />
        </label>
        <label className="min-w-0">
          <span className="mb-2 block text-sm font-bold">По дату включительно</span>
          <input
            ref={end}
            name="views_to"
            type="date"
            defaultValue={to}
            min={from || today}
            max={today}
            className={fieldClass}
            onChange={(event) => {
              if (!event.target.validity.valid) {
                event.stopPropagation();
                event.target.reportValidity();
                event.target.value = to;
              }
            }}
          />
        </label>
      </fieldset>
    </>
  );
}
