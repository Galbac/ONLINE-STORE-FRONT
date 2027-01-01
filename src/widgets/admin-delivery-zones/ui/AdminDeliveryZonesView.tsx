"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { decimalInputProps } from "@/shared/lib/decimal-input";
import { toPriceFormat } from "@/shared/lib/format";
import { AddressInput } from "@/features/address-search";
import { PaginationFooter } from "@/shared/ui/pagination";
import { guardNavigation } from "@/shared/lib/useUnsavedChanges";

import { useRouter } from "next/navigation";
import { useFormChanges, type SaveResult } from "@/shared/lib/useFormChanges";
import { confirmAction } from "@/shared/ui/action-dialog";
import { AdminAutoFiltersForm, AdminTableCell as TableCell } from "@/shared/ui";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ChevronDown, Edit2, Save, Trash2, X } from "lucide-react";
import {
  adminDeliveryApi,
  type AdminDeliveryZoneListResponse,
  type AdminDeliveryZoneResponse,
} from "@/entities/admin-delivery";
import { ROUTES } from "@/shared/config";
import { getAdminErrorMessage } from "@/shared/api";
import { DeliveryTabs } from "@/widgets/admin-delivery-settings";

export interface AdminDeliveryFilters {
  city: string;
  is_active: string;
  limit: string;
  page: string;
  q: string;
}

interface AdminDeliveryZonesViewProps {
  canUpdate: boolean;
  canDelete: boolean;
  filters: AdminDeliveryFilters;
  zones: AdminDeliveryZoneListResponse;
}

export const AdminDeliveryZonesView = ({
  canUpdate,
  canDelete,
  filters,
  zones: initialZones,
}: AdminDeliveryZonesViewProps) => {
  const router = useRouter();
  const [updated, setUpdated] = useState<{ initial: AdminDeliveryZoneListResponse; data: AdminDeliveryZoneListResponse } | null>(null);
  const listing = updated?.initial === initialZones ? updated.data : initialZones;
  const zones = listing.items;
  const [editingZoneId, setEditingZoneId] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<number | "create" | null>(null);

  const refreshList = async (): Promise<void> => {
    try {
      const response = await adminDeliveryApi.getZones({
        ...(filters.city ? { city: filters.city } : {}),
        ...(filters.is_active ? { is_active: filters.is_active } : {}),
        ...(filters.q ? { q: filters.q } : {}),
        page: String(listing.page),
        limit: String(listing.limit),
        include_deleted: "false",
      });
      if (response.page > Math.max(1, response.pages) && (!filters.city || response.cities.includes(filters.city))) {
        const url = new URL(window.location.href);
        url.searchParams.set("page", String(Math.max(1, response.pages)));
        router.replace(url.pathname + url.search, { scroll: false });
        return;
      }
      setUpdated({ initial: initialZones, data: response });
    } catch (reason: unknown) {
      setError(`Не удалось обновить список после сохранения: ${getAdminErrorMessage(reason, "Обновите страницу.")}`);
    }
  };

  const handleCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setPendingId("create");
    setMessage(null);
    setError(null);

    return adminDeliveryApi
      .createZone(getZonePayload(formData))
      .then(async () => {
        form.reset();
        await refreshList();
        setMessage("Зона доставки создана.");
        return true;
      })
      .catch((err: unknown) => setError(getAdminErrorMessage(err, "Не удалось создать зону.")))
      .finally(() => setPendingId(null));
  };

  const handleUpdate = (event: FormEvent<HTMLFormElement>, zoneId: number) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setPendingId(zoneId);
    setMessage(null);
    setError(null);

    return adminDeliveryApi
      .updateZone(zoneId, getZonePayload(formData))
      .then(async () => {
        await refreshList();
        setEditingZoneId(null);
        return true;
      })
      .catch((err: unknown) => setError(getAdminErrorMessage(err, "Не удалось сохранить зону.")))
      .finally(() => setPendingId(null));
  };

  const handleDelete = async (zoneId: number): Promise<void> => {
    const zone = zones.find((item) => item.id === zoneId);
    if (!zone || !await confirmAction("Удалить зону доставки?", {
      preview: `${zone.city} · ${zone.name}${zone.tariff_zone_id === zone.id ? " · Сейчас определяет тариф города" : ""}`,
    })) return;
    setPendingId(zoneId);
    setMessage(null);
    setError(null);

    void adminDeliveryApi
      .deleteZone(zoneId)
      .then(async (response) => {
        await refreshList();
        setMessage(response.message);
      })
      .catch((err: unknown) => setError(getAdminErrorMessage(err, "Не удалось удалить зону.")))
      .finally(() => setPendingId(null));
  };

  return (
    <div className="space-y-3 md:space-y-6">
      <section className="shift-list-head">
        <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Зоны доставки</h1>
        <p className="text-text-secondary mt-2 text-sm">
          Для всего города действует тариф первой созданной активной зоны. Порядок показа на цену не влияет.
        </p>
      </section>
      <DeliveryTabs />

      {message ? <Alert tone="success">{message}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}

      <Filters cities={listing.cities} filters={filters} route={ROUTES.ADMIN_DELIVERY_ZONES} />

      <DeliveryCreatePanel title="Создание зоны">
        <ZoneForm disabled={pendingId === "create"} onSubmit={handleCreate} submitText="Создать" />
      </DeliveryCreatePanel>

      <section className="border-border bg-bg-primary shadow-soft overflow-hidden rounded-lg border">
        <div className="border-border flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <h2 className="text-text-primary font-bold">Список зон</h2>
          <span className="text-text-secondary text-sm">
            {zones.length} из {listing.total}
          </span>
        </div>
        {zones.length > 0 ? (
          <div className="@container overflow-x-auto">
            <table className="w-full border-collapse text-left @max-5xl:block">
              <thead className="@max-5xl:sr-only bg-bg-secondary text-text-muted text-xs uppercase">
                <tr>
                  <TableHeader>Город</TableHeader>
                  <TableHeader>Зона</TableHeader>
                  <TableHeader>Стоимость</TableHeader>
                  <TableHeader>Бесплатно от</TableHeader>
                  <TableHeader>Минимум</TableHeader>
                  <TableHeader>Активность</TableHeader>
                  <TableHeader>Действия</TableHeader>
                </tr>
              </thead>
              <tbody className="@max-5xl:block">
                {zones.map((zone) => (
                  <ZoneRow
                    canUpdate={canUpdate}
                    canDelete={canDelete}
                    editing={editingZoneId === zone.id}
                    key={zone.id}
                    onCancel={() => guardNavigation(() => setEditingZoneId(null))}
                    onDelete={() => handleDelete(zone.id)}
                    onEdit={() => guardNavigation(() => setEditingZoneId(zone.id))}
                    onUpdate={(event) => handleUpdate(event, zone.id)}
                    pending={pendingId === zone.id}
                    zone={zone}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-text-secondary p-5">Зоны доставки не найдены.</p>
        )}
        <PaginationFooter list={listing} />
      </section>
    </div>
  );
};

const ZoneRow = ({
  canUpdate,
  canDelete,
  editing,
  onCancel,
  onDelete,
  onEdit,
  onUpdate,
  pending,
  zone,
}: {
  canUpdate: boolean;
  canDelete: boolean;
  editing: boolean;
  onCancel: () => void;
  onDelete: () => void;
  onEdit: () => void;
  onUpdate: (event: FormEvent<HTMLFormElement>) => SaveResult;
  pending: boolean;
  zone: AdminDeliveryZoneResponse;
}) => {
  const editorRef = useRef<HTMLTableCellElement>(null);
  useEffect(() => {
    if (!editing) return;
    editorRef.current?.querySelector("input")?.focus({ preventScroll: true });
    editorRef.current?.querySelector("form")?.scrollIntoView({ block: "nearest", inline: "start", behavior: "instant" });
  }, [editing]);

  if (editing) {
    return (
      <tr className="border-border border-t @max-5xl:block">
        <td colSpan={7} className="p-4 @max-5xl:block" ref={editorRef}>
          <ZoneForm disabled={pending} onCancel={onCancel} onSubmit={onUpdate} submitText="Сохранить" zone={zone} />
        </td>
      </tr>
    );
  }

  return (
    <tr className="border-border border-t align-top @max-5xl:grid @max-5xl:grid-cols-2 @max-5xl:items-start @max-5xl:gap-3 @max-5xl:p-3 @xl:grid-cols-4">
      <TableCell label="Город" className="@max-5xl:col-span-2 @5xl:min-w-32">{zone.city}</TableCell>
      <TableCell label="Зона" className="@max-5xl:col-span-2">
        <p className="font-bold [overflow-wrap:anywhere]">{zone.name}</p>
        {zone.is_active && !zone.is_deleted && zone.tariff_zone_id != null ? (
          zone.id === zone.tariff_zone_id ? (
            <span className="text-success mt-1 block text-xs font-bold">Действующий тариф</span>
          ) : (
            <span className="text-text-secondary mt-1 block text-xs font-medium [overflow-wrap:anywhere]">
              Сейчас действует «{zone.tariff_zone_name ?? `Зона №${zone.tariff_zone_id}`}»
            </span>
          )
        ) : null}
        {zone.description ? <p className="text-text-muted mt-1 text-xs [overflow-wrap:anywhere]">{zone.description}</p> : null}
      </TableCell>
      <TableCell label="Стоимость">{formatMoney(zone.delivery_price)}</TableCell>
      <TableCell label="Бесплатно от">{formatMoney(zone.free_delivery_from)}</TableCell>
      <TableCell label="Минимум">{formatMoney(zone.min_order_amount)}</TableCell>
      <TableCell label="Активность">
        <StatusPill active={zone.is_active} />
      </TableCell>
      <TableCell className="@max-5xl:col-span-2 @max-5xl:self-end @max-5xl:text-right @xl:col-end-5">
        <div className="flex gap-2 @max-5xl:justify-end">
          <IconButton
            disabled={pending || !canUpdate}
            icon={<Edit2 size={16} />}
            label="Редактировать"
            onClick={onEdit}
          />
          <IconButton
            danger
            disabled={pending || !canDelete}
            icon={<Trash2 size={16} />}
            label="Удалить"
            onClick={onDelete}
          />
        </div>
      </TableCell>
    </tr>
  );
};

const ZoneForm = ({
  disabled,
  onCancel,
  onSubmit,
  submitText,
  zone,
}: {
  disabled: boolean;
  onCancel?: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => SaveResult;
  submitText: string;
  zone?: AdminDeliveryZoneResponse;
}) => {
  const [city, setCity] = useState(zone?.city ?? "");
  const changes = useFormChanges(zone?.id, city !== (zone?.city ?? ""));
  return (
  <form {...changes.bindings} onReset={() => setCity(zone?.city ?? "")} className={`mt-4 grid gap-3 scroll-mt-24 md:grid-cols-2 xl:grid-cols-4 ${zone ? "max-w-[calc(100vw-4rem)] md:max-w-none" : ""}`} onSubmit={changes.submit(onSubmit)}>
    {zone?.is_active && zone.tariff_zone_id != null && city === zone.city ? (
      <p className="bg-bg-secondary text-text-primary rounded-xl px-4 py-3 text-sm font-medium [overflow-wrap:anywhere] md:col-span-2 xl:col-span-4">
        {zone.id === zone.tariff_zone_id
          ? "Этот тариф применяется ко всем адресам города."
          : `Стоимость доставки сейчас задаёт зона «${zone.tariff_zone_name ?? zone.tariff_zone_id}».`}
      </p>
    ) : null}
    <AddressInput admin value={city} label="Город" name="city" onChange={setCity}
      onSelect={item => { setCity(item.city); changes.bindings.onChange(); }} />
    <Input defaultValue={zone?.name} label="Название зоны" name="name" required />
    <Input
      defaultValue={zone?.delivery_price ?? undefined}
      label="Стоимость доставки"
      min="0"
      name="delivery_price"
      required
      step="0.01"
      type="number"
    />
    <Input
      defaultValue={zone?.free_delivery_from ?? undefined}
      label="Бесплатно от"
      min="0"
      name="free_delivery_from"
      step="0.01"
      type="number"
    />
    <Input
      defaultValue={zone?.min_order_amount ?? undefined}
      label="Минимальная сумма"
      min="0"
      name="min_order_amount"
      required
      step="0.01"
      type="number"
    />
    <Input
      defaultValue={zone ? String(zone.sort_order) : "0"}
      label="Порядок показа"
      min="0"
      name="sort_order"
      step="1"
      type="number"
    />
    <SelectBoolean defaultValue={zone?.is_active ?? true} label="Активность" name="is_active" />
    <p className="text-text-muted text-xs md:col-span-2 xl:col-span-4">
      Минимум зоны не уменьшает общий минимум заказа магазина. Пустой порог бесплатной доставки использует общие настройки.
    </p>
    <label className="md:col-span-2 xl:col-span-4">
      <span className="mb-2 block text-sm font-bold">Описание</span>
      <input
        className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
        defaultValue={zone?.description ?? undefined}
        name="description"
      />
    </label>
    <ReadySubmit
      className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:opacity-60"
      disabled={disabled || (!!zone && !changes.changed)}
      type="submit"
    >
      <Save size={16} /> {submitText}
    </ReadySubmit>
    {onCancel && (
      <button
        className="bg-error text-white hover:opacity-90 inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:opacity-60"
        disabled={disabled}
        onClick={onCancel}
        type="button"
      >
        <X size={16} />
        Отмена
      </button>
    )}
  </form>
);
};

export const DeliveryCreatePanel = ({ title, children }: { title: string; children: ReactNode }) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="border-border bg-bg-primary shadow-soft rounded-lg border p-3 md:p-5">
      <h2 className="text-text-primary font-bold md:text-lg">
        <span className="hidden md:inline">{title}</span>
        <button
          type="button"
          className="flex min-h-11 w-full items-center justify-between gap-2 text-sm md:hidden"
          aria-expanded={expanded}
          aria-controls="delivery-create-form"
          onClick={() => setExpanded((open) => !open)}
        >
          {title}
          <ChevronDown aria-hidden size={18} className={expanded ? "rotate-180" : undefined} />
        </button>
      </h2>
      <div id="delivery-create-form" className={expanded ? undefined : "max-md:hidden"}>
        {children}
      </div>
    </section>
  );
};

export const Filters = ({ cities, filters, route }: {
  cities: string[];
  filters: AdminDeliveryFilters;
  route: string;
}) => {
  const router = useRouter();

  useEffect(() => {
    if (!filters.city || cities.includes(filters.city)) return;
    const url = new URL(window.location.href);
    const city = cities.find(value => value.toLowerCase() === filters.city.trim().toLowerCase());
    if (city) url.searchParams.set("city", city);
    else {
      url.searchParams.delete("city");
      url.searchParams.delete("page");
    }
    router.replace(url.pathname + url.search, { scroll: false });
  }, [filters.city, cities, router]);

  return (
    <AdminAutoFiltersForm mobileFilters={filters} action={route} resetHref={route}>
      <div className="grid gap-3 md:grid-cols-4">
        <Input defaultValue={filters.q} label="Поиск" name="q" />
        <label className="block">
          <span className="mb-2 block text-sm font-bold">Город</span>
          <select
            className="border-border bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm"
            defaultValue={filters.city}
            name="city"
          >
            <option value="">Все города</option>
            {cities.map(city => <option key={city} value={city}>{city}</option>)}
          </select>
        </label>
        <SelectString defaultValue={filters.is_active} label="Активность" name="is_active" />
      </div>
    </AdminAutoFiltersForm>
  );
};

const Input = ({
  defaultValue,
  label,
  min,
  name,
  required = false,
  step,
  type = "text",
}: {
  defaultValue?: string | undefined;
  label: string;
  min?: string | undefined;
  name: string;
  required?: boolean;
  step?: string | undefined;
  type?: string;
}) => (
  <label className="block">
    <span className="mb-2 block text-sm font-bold">{label}</span>
    <input
      className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
      placeholder={name === "q" ? "Поиск по названию" : undefined}
      autoComplete={name === "city" ? "off" : undefined}
      defaultValue={defaultValue}
      min={min}
      name={name}
      required={required}
      {...(step === "0.01" ? decimalInputProps() : { step, type })}
    />
  </label>
);

const SelectBoolean = ({
  defaultValue,
  label,
  name,
}: {
  defaultValue: boolean;
  label: string;
  name: string;
}) => (
  <label className="block">
    <span className="mb-2 block text-sm font-bold">{label}</span>
    <select
      className="border-border bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm"
      defaultValue={String(defaultValue)}
      name={name}
    >
      <option value="true">Активна</option>
      <option value="false">Неактивна</option>
    </select>
  </label>
);

const SelectString = ({
  defaultValue,
  label,
  name,
}: {
  defaultValue: string;
  label: string;
  name: string;
}) => (
  <label className="block">
    <span className="mb-2 block text-sm font-bold">{label}</span>
    <select
      className="border-border bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm"
      defaultValue={defaultValue}
      name={name}
    >
      <option value="">Все</option>
      <option value="true">Активные</option>
      <option value="false">Неактивные</option>
    </select>
  </label>
);

const IconButton = ({
  danger = false,
  disabled,
  icon,
  label,
  onClick,
}: {
  danger?: boolean;
  disabled: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) => (
  <button
    aria-label={label}
    className={
      danger
        ? "border-border text-error hover:bg-bg-hover inline-flex size-11 items-center justify-center rounded-lg border @5xl:size-9"
        : "border-border hover:bg-bg-hover inline-flex size-11 items-center justify-center rounded-lg border @5xl:size-9"
    }
    disabled={disabled}
    onClick={onClick}
    type="button"
  >
    {icon}
  </button>
);

const TableHeader = ({ children }: { children?: ReactNode }) => (
  <th className="px-4 py-3 font-bold">{children}</th>
);
const Alert = ({ children, tone }: { children: ReactNode; tone: "error" | "success" }) => (
  <div
    role={tone === "error" ? "alert" : "status"}
    className={
      tone === "success"
        ? "border-border bg-bg-primary text-success rounded-lg border p-4 text-sm font-bold"
        : "border-border bg-bg-primary text-error rounded-lg border p-4 text-sm font-bold"
    }
  >
    {children}
  </div>
);
const StatusPill = ({ active }: { active: boolean }) => (
  <span
    className={
      active
        ? "text-success inline-flex rounded-lg bg-green-50 px-2.5 py-1 text-xs font-bold"
        : "text-error inline-flex rounded-lg bg-red-50 px-2.5 py-1 text-xs font-bold"
    }
  >
    {active ? "Активна" : "Неактивна"}
  </span>
);
const formatMoney = (value?: string | null): string => value == null ? "По настройкам магазина" : toPriceFormat(value);
const getRequiredFormValue = (formData: FormData, key: string): string => {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
};
const getNullableFormValue = (formData: FormData, key: string): string | null =>
  getRequiredFormValue(formData, key) || null;
const getNumberFormValue = (formData: FormData, key: string): number => {
  const value = Number(getRequiredFormValue(formData, key));
  return Number.isInteger(value) && value >= 0 ? value : 0;
};
const getZonePayload = (formData: FormData) => ({
  city: getRequiredFormValue(formData, "city"),
  delivery_price: getNullableFormValue(formData, "delivery_price"),
  description: getNullableFormValue(formData, "description"),
  free_delivery_from: getNullableFormValue(formData, "free_delivery_from"),
  is_active: formData.get("is_active") === "true",
  min_order_amount: getNullableFormValue(formData, "min_order_amount"),
  name: getRequiredFormValue(formData, "name"),
  sort_order: getNumberFormValue(formData, "sort_order"),
});
