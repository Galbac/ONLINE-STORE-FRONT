"use client";

import { useEffect, useRef, useState } from "react";
import { useModalFocus } from "@/shared/lib/useModalFocus";
import type { Suggestion } from "./AddressInput";
import "leaflet/dist/leaflet.css";

type Props = {
  item: Suggestion;
  onCancel: () => void;
  onConfirm: (item: Suggestion) => void;
};

export function ConfirmAddressPoint({ item, onCancel, onConfirm }: Props) {
  const dialog = useModalFocus<HTMLDivElement>(true, onCancel);
  const root = useRef<HTMLDivElement>(null);
  const [point, setPoint] = useState<[number, number] | null>(null);
  const locate = useRef<() => void>(() => {});
  const [geoError, setGeoError] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let disposed = false;
    let remove: (() => void) | undefined;
    void import("leaflet").then(L => {
      if (disposed || !root.current) return;
      const map = L.map(root.current).setView(item.map_center ?? [60, 90], item.map_center ? 16 : 3);
      remove = () => { map.remove(); };
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>',
      }).on("tileerror", () => setError(true)).on("tileload", () => setError(false)).addTo(map);
      const marker = L.circleMarker(map.getCenter(), { radius: 10, color: "#fff", weight: 3,
        fillColor: "#b40533", fillOpacity: 1, interactive: false });
      const select = (location: import("leaflet").LatLng) => {
        const { lat, lng } = location.wrap();
        marker.setLatLng([lat, lng]).addTo(map);
        setPoint([lat, lng]);
      };
      locate.current = () => {
        setGeoError(false);
        if (!navigator.geolocation) return setGeoError(true);
        navigator.geolocation.getCurrentPosition(({ coords }) => {
          if (disposed) return;
          const position = L.latLng(coords.latitude, coords.longitude);
          map.setView(position, 18);
          select(position);
        }, () => { if (!disposed) setGeoError(true); }, { enableHighAccuracy: true, timeout: 10000 });
      };
      map.on("click", e => select(e.latlng));
      map.on("keydown", e => {
        if (e.originalEvent.key === "Enter" && e.originalEvent.target === root.current) {
          e.originalEvent.preventDefault();
          select(map.getCenter());
        }
      });
    }).catch(() => { if (!disposed) setError(true); });
    return () => { disposed = true; remove?.(); };
  }, [item]);

  return <div className="fixed inset-0 z-[200] grid place-items-center bg-black/45 p-3" onMouseDown={e => e.stopPropagation()}>
    <div ref={dialog} role="dialog" aria-modal="true" aria-label="Уточните точку на карте"
      className="max-h-[95dvh] w-full max-w-lg overflow-auto rounded-2xl bg-white p-4 text-slate-900 shadow-xl"
      onClick={e => e.stopPropagation()}>
      <h3 className="text-lg font-bold">Уточните точку на карте</h3>
      <p className="mt-1 text-sm">{[item.parent_city, item.city, item.street, item.house, item.building && "корп. " + item.building].filter(Boolean).join(", ")}</p>
      <p className="mb-3 mt-2 text-sm text-slate-600">{item.warning || "Уточните адрес"}. Нажмите на нужный дом, затем подтвердите точку.</p>
      <div ref={root} aria-label="Карта. Стрелки для перемещения, Enter для выбора центра"
        className="isolate h-[42dvh] min-h-44 rounded-xl" />
      <button type="button" onClick={() => locate.current()} className="mt-3 text-sm font-semibold text-accent-primary">Моё местоположение</button>
      {geoError && <p role="alert" className="text-sm text-amber-800">Геолокация недоступна. Укажите дом на карте.</p>}
      {error && <p role="alert" className="mt-2 text-sm text-rose-700">Карта не загрузилась. Проверьте соединение.</p>}
      <div className="mt-4 flex justify-between gap-2">
        <button type="button" className="rounded-lg px-3 text-sm font-semibold" onClick={onCancel}>Отмена</button>
        <button type="button" className="rounded-xl bg-accent-primary px-4 py-3 text-sm font-semibold text-white disabled:bg-slate-400"
          disabled={!point} onClick={() => point && onConfirm({ ...item, latitude: point[0], longitude: point[1], requires_confirmation: false })}>
          Подтвердить точку
        </button>
      </div>
    </div>
  </div>;
}
