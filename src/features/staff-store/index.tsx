import { MapPin } from "lucide-react";
import { deliveryApi } from "@/entities/delivery";

export type StaffStores = { id: number; label: string }[] | null;

export async function loadStaffStores(): Promise<StaffStores> {
  const points = await deliveryApi.getAllPickupPoints({ only_active: true }).catch(() => null);
  if (!points) return null;
  const addresses = new Set<string>();
  const shared = new Set<string>();
  const entries = points.items.map(({ id, city, address, name }) => {
    const label = [city, address || name].filter(Boolean).join(", ");
    const key = label.toLowerCase().replaceAll("ё", "е").replace(/[^a-zа-я0-9]+/g, " ").trim();
    if (addresses.has(key)) shared.add(key);
    addresses.add(key);
    return { id, name, label, key };
  });
  return entries.map(({ id, label, key, name }) => ({
    id,
    label: shared.has(key) ? `№${id} · ${label} · ${name}` : label,
  }));
}

export const storeName = (stores: StaffStores, id?: number | null): string =>
  id == null ? "Все магазины" : stores?.find(item => item.id === id)?.label ?? `Магазин №${id}`;

export function StaffStoreField({ stores, value, locked, creating }: {
  stores: StaffStores;
  value?: number | null;
  locked?: boolean;
  creating?: boolean;
}) {
  const unavailable = value != null && !stores?.some(store => store.id === value);
  return (
    <div className="min-w-0 rounded-2xl border border-border bg-bg-secondary p-4">
      <label className="block">
        <span className="mb-2 flex items-center gap-2 text-sm font-bold"><MapPin size={17} aria-hidden />Магазин сотрудника</span>
        {locked || !stores ? (
          <span className="block text-sm font-medium [overflow-wrap:anywhere]">{storeName(stores, value)}</span>
        ) : (
          <select
            className="h-11 w-full min-w-0 truncate rounded-xl border border-border bg-bg-primary px-3 text-sm focus:border-accent-primary"
            key={value ?? "all"} name="assigned_pickup_point_id" defaultValue={value ?? ""}
          >
            <option value="">Все магазины</option>
            {unavailable && <option value={value ?? ""}>Магазин №{value} · недоступен</option>}
            {stores.map(store => <option key={store.id} value={store.id}>{store.label}</option>)}
          </select>
        )}
      </label>
      <p className="mt-2 text-xs leading-5 text-text-secondary">
        {!stores && !locked
          ? (creating ? "Не удалось загрузить магазины. Обновите страницу для создания сотрудника." : "Магазины не загрузились. Текущее назначение сохранится.")
          : "Выбор ограничивает заказы и уведомления о них. Остальные возможности зависят от роли."}
      </p>
    </div>
  );
}
