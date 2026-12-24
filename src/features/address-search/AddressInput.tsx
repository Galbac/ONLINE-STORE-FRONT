"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmAddressPoint } from "./ConfirmAddressPoint";
import { MapPin } from "lucide-react";
import { adminApiClient, apiClient, API_ENDPOINTS } from "@/shared/api";

export interface Suggestion {
  warning?: string;
  parent_city?: string;
  map_center?: [number, number] | null;
  requires_confirmation?: boolean;
  city: string;
  street: string;
  house: string;
  building: string;
  latitude: number | null;
  longitude: number | null;
}

export const addressLine = (item: Suggestion) =>
  [item.street, item.house, item.building && `корп. ${item.building}`].filter(Boolean).join(", ");

type Props = {
  value: string;
  label: string;
  name: string;
  admin?: boolean;
  delivery?: boolean;
  required?: boolean;
  city?: string;
  street?: string;
  entrance?: string;
  invalid?: boolean;
  placeholder?: string;
  onChange: (value: string) => void;
  onSelect: (item: Suggestion) => void;
};

type Result = { provider: string | null; items: Suggestion[] };

export function AddressInput({ value, name, label, city = "", street, entrance, admin, delivery, invalid, required = true, placeholder, onChange, onSelect }: Props) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Suggestion | null>(null);
  const [editing, setEditing] = useState(false);
  const [active, setActive] = useState(-1);
  const [response, setResponse] = useState<Result | null>(null);
  const [position, setPosition] = useState<React.CSSProperties>({});
  const query = [street, value].filter(Boolean).join(" ").trim();
  const kind = name === "city" || name === "default_city" ? "city" : "address";
  const open = editing && !!response?.items.length;

  useEffect(() => {
    if (!editing || !value.trim() || query.length < 3 || query.length > 200) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const data = { query, city, kind, entrance: entrance?.trim().slice(0, 20) ?? "" };
      try {
        const url = admin ? API_ENDPOINTS.ADMIN.ADDRESS_SEARCH + "/suggest"
          : delivery ? API_ENDPOINTS.DELIVERY.ADDRESS_SUGGEST : API_ENDPOINTS.PROFILE.ADDRESS_SUGGEST;
        const result = await (admin ? adminApiClient : apiClient).post<typeof data, Result>(
          url, data, undefined, controller.signal,
        );
        if (!controller.signal.aborted) setResponse(result);
      } catch {
        if (!controller.signal.aborted) setResponse({ items: [], provider: null });
      }
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [admin, city, delivery, editing, entrance, kind, query, value]);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (!ref.current) return;
      const rect = ref.current.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, 310), window.innerWidth - 24);
      const viewport = window.visualViewport;
      const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight);
      const below = bottom - rect.bottom - 12;
      const above = rect.top - (viewport?.offsetTop ?? 0) - 12;
      const flip = below < 220 && above > below;
      setPosition({
        left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)),
        top: flip ? rect.top - 4 : rect.bottom + 4,
        transform: flip ? "translateY(-100%)" : undefined,
        maxHeight: Math.max(0, Math.min(260, flip ? above : below)),
        width,
      });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
    };
  }, [open]);

  const close = () => {
    setEditing(false);
    setActive(-1);
    setResponse(null);
  };
  const choose = (item: Suggestion) => {
    close();
    if (item.requires_confirmation && !delivery) setPending(item);
    else onSelect(item);
  };
  return (
    <div className="min-w-0">
      {pending && createPortal(<ConfirmAddressPoint item={pending} onCancel={() => setPending(null)}
        onConfirm={item => { setPending(null); onSelect(item); }} />, document.body)}
      <label htmlFor={id} className={admin ? "mb-2 block text-sm font-bold" : "mb-1.5 block text-xs font-semibold text-slate-700"}>
        {label}{!admin && <span className="text-rose-500"> *</span>}
      </label>
      <input
        id={id} ref={ref} name={name} required={required} value={value} autoComplete="off" role="combobox"
        aria-expanded={open} aria-autocomplete="list" aria-controls={open ? id + "-list" : undefined}
        aria-activedescendant={active >= 0 ? id + "-" + active : undefined} aria-invalid={invalid}
        placeholder={placeholder}
        className={`bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 ${invalid ? "border-rose-400" : "border-border"}`}
        onBlur={close}
        onChange={event => {
          setResponse(null);
          setActive(-1);
          setEditing(true);
          onChange(event.target.value);
        }}
        onKeyDown={event => {
          if (!open || !response) return;
          const count = response.items.length;
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close();
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const next = event.key === "ArrowDown" ? (active + 1) % count : active <= 0 ? count - 1 : active - 1;
            setActive(next);
            document.getElementById(id + "-" + next)?.scrollIntoView({ block: "nearest" });
          } else if (event.key === "Enter" && active >= 0) {
            event.preventDefault();
            const item = response.items[active];
            if (item) choose(item);
          }
        }}
      />
      {editing && response && !open && <span className="mt-1 block text-xs text-slate-500">Нет подсказок. Можно заполнить вручную.</span>}
      {open && response && createPortal(
        <div style={position} className="fixed z-[150] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
          <div role="listbox" id={id + "-list"} aria-label={label}>
            {response.items.map((item, index) => (
              <button
                type="button" role="option" tabIndex={-1} id={id + "-" + index} key={index}
                aria-selected={index === active}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-900 hover:bg-emerald-50 aria-selected:bg-emerald-50"
                onMouseDown={event => event.preventDefault()} onClick={() => choose(item)}
              >
                <MapPin size={16} className="shrink-0 text-emerald-700" />
                <span>{addressLine(item) || item.city}
                  {item.street && <span className="block text-xs text-slate-500">{[item.parent_city, item.city].filter(Boolean).join(", ")}</span>}
                  {item.warning && <span className="block text-xs text-amber-800">{item.warning}</span>}
                  {item.requires_confirmation && <span className="block text-xs font-semibold text-amber-800">
                    {delivery ? "Нет точных координат дома" : "Уточнить точку на карте"}
                  </span>}
                </span>
              </button>
            ))}
          </div>
          {response.provider === "photon" && <a className="block px-3 py-1 text-xs text-slate-500 underline"
            href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer"
            onMouseDown={event => event.preventDefault()}>© OpenStreetMap</a>}
        </div>, document.body,
      )}
    </div>
  );
}
