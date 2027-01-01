"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { PaginationFooter } from "@/shared/ui/pagination";
import { guardNavigation } from "@/shared/lib/useUnsavedChanges";

import { useRouter } from "next/navigation";
import { useFormChanges, type SaveResult } from "@/shared/lib/useFormChanges";
import { confirmAction } from "@/shared/ui/action-dialog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Edit2, Plus, Save, Trash2, X } from "lucide-react";
import {
  adminDeliveryApi,
  type AdminPickupPointListResponse,
  type AdminPickupPointResponse,
} from "@/entities/admin-delivery";
import { PICKUP_POINTS_UPDATED_KEY } from "@/entities/delivery";
import { safeLocalStorage } from "@/shared/lib/safe-storage";
import { WeeklyScheduleEditor } from "@/widgets/admin-settings";
import { DEFAULT_DAYS, pointSchedule, useDynamicStoreInfo } from "@/entities/settings";
import type { DayScheduleItem } from "@/entities/admin-settings";
import { ROUTES } from "@/shared/config";
import { AdminTableCell as TableCell } from "@/shared/ui";
import { getAdminErrorMessage } from "@/shared/api";
import { AddressInput, addressLine } from "@/features/address-search";
import { PhoneInput } from "@/shared/ui/phone-input";
import { formatPhoneMask, normalizePhoneNumber } from "@/shared/lib/format/phone";
import { DeliveryTabs } from "@/widgets/admin-delivery-settings";
import { Filters, type AdminDeliveryFilters } from "@/widgets/admin-delivery-zones";

type PointPayload = ReturnType<typeof getPickupPointPayload> & { latitude: string | null; longitude: string | null };

interface AdminPickupPointsViewProps {
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  filters: AdminDeliveryFilters;
  pickupPoints: AdminPickupPointListResponse;
}

export const AdminPickupPointsView = ({
  canCreate,
  canUpdate,
  canDelete,
  filters,
  pickupPoints: initialPickupPoints,
}: AdminPickupPointsViewProps) => {
  const router = useRouter();
  const [updated, setUpdated] = useState<{ initial: AdminPickupPointListResponse; data: AdminPickupPointListResponse } | null>(null);
  const listing = updated?.initial === initialPickupPoints ? updated.data : initialPickupPoints;
  const pickupPoints = listing.items;
  const [editor, setEditor] = useState<number | "create" | null>(null);
  const creating = editor === "create";
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<number | "create" | null>(null);
  const changeEditor = (next: typeof editor) => {
    guardNavigation(() => {
      setMessage(null);
      setError(null);
      setEditor(next);
    });
  };

  const refreshList = async (): Promise<void> => {
    safeLocalStorage.setItem(PICKUP_POINTS_UPDATED_KEY, String(Date.now()));
    try {
      const response = await adminDeliveryApi.getPickupPoints({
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
      setUpdated({ initial: initialPickupPoints, data: response });
    } catch (reason: unknown) {
      setError(`Не удалось обновить список после сохранения: ${getAdminErrorMessage(reason, "Обновите страницу.")}`);
    }
  };

  const handleCreate = (payload: PointPayload) => {
    setPendingId("create");
    setMessage(null);
    setError(null);

    return adminDeliveryApi
      .createPickupPoint(payload)
      .then(async () => {
        await refreshList();
        setEditor(null);
        setMessage("Точка самовывоза создана.");
        return true;
      })
      .catch((err: unknown) => setError(getAdminErrorMessage(err, "Не удалось создать точку самовывоза.")))
      .finally(() => setPendingId(null));
  };

  const handleUpdate = (payload: PointPayload, pointId: number) => {
    setPendingId(pointId);
    setMessage(null);
    setError(null);

    return adminDeliveryApi
      .updatePickupPoint(pointId, payload)
      .then(async () => {
        await refreshList();
        setEditor(null);
        return true;
      })
      .catch((err: unknown) => setError(getAdminErrorMessage(err, "Не удалось сохранить точку самовывоза.")))
      .finally(() => setPendingId(null));
  };

  const handleDelete = async (pointId: number): Promise<void> => {
    if (!await confirmAction("Удалить точку самовывоза?")) return;
    setPendingId(pointId);
    setMessage(null);
    setError(null);

    void adminDeliveryApi
      .deletePickupPoint(pointId)
      .then(async (response) => {
        await refreshList();
        setMessage(response.message);
      })
      .catch((err: unknown) => setError(getAdminErrorMessage(err, "Не удалось удалить точку самовывоза.")))
      .finally(() => setPendingId(null));
  };

  return (
    <div className="space-y-3 md:space-y-6">
      <section className="shift-list-head flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Точки самовывоза</h1>
          <p className="text-text-secondary mt-2 hidden md:block">
            Адреса, график работы, контакты и активность пунктов.
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            aria-expanded={creating}
            aria-controls={creating ? "pickup-create-form" : undefined}
            disabled={pendingId !== null}
            onClick={() => changeEditor(creating ? null : "create")}
            className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:opacity-60"
          >
            {creating ? <X size={16} /> : <Plus size={16} />}
            {creating ? "Скрыть форму" : "Добавить точку"}
          </button>
        )}
      </section>
      <DeliveryTabs />

      {message ? <Alert tone="success">{message}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}

      <Filters cities={listing.cities} filters={filters} route={ROUTES.ADMIN_DELIVERY_PICKUP_POINTS} />

      {canCreate && creating && (
        <section id="pickup-create-form" className="border-border bg-bg-primary shadow-soft rounded-lg border p-3 md:p-5">
          <h2 className="text-text-primary font-bold md:text-lg">Создание точки</h2>
          <PickupPointForm
            disabled={pendingId === "create"}
            onCancel={() => changeEditor(null)}
            onSubmit={handleCreate}
            submitText="Создать"
          />
        </section>
      )}

      <section className="border-border bg-bg-primary shadow-soft overflow-hidden rounded-lg border">
        <div className="border-border flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <h2 className="text-text-primary font-bold">Список точек</h2>
          <span className="text-text-secondary text-sm">
            {pickupPoints.length} из {listing.total}
          </span>
        </div>
        {pickupPoints.length > 0 ? (
          <div className="@container overflow-x-auto">
            <table className="w-full border-collapse text-left @max-5xl:block">
              <thead className="@max-5xl:sr-only bg-bg-secondary text-text-muted text-xs uppercase">
                <tr>
                  <TableHeader>Город</TableHeader>
                  <TableHeader>Название и адрес</TableHeader>
                  <TableHeader>Режим</TableHeader>
                  <TableHeader>Телефон</TableHeader>
                  <TableHeader>Сортировка</TableHeader>
                  <TableHeader>Активность</TableHeader>
                  <TableHeader>Действия</TableHeader>
                </tr>
              </thead>
              <tbody className="@max-5xl:block">
                {pickupPoints.map((point) => (
                  <PickupPointRow
                    canUpdate={canUpdate}
                    canDelete={canDelete}
                    editing={editor === point.id}
                    key={point.id}
                    onCancel={() => changeEditor(null)}
                    onDelete={() => handleDelete(point.id)}
                    onEdit={() => changeEditor(point.id)}
                    onUpdate={(payload) => handleUpdate(payload, point.id)}
                    pending={pendingId !== null}
                    point={point}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-text-secondary p-5">Точки самовывоза не найдены.</p>
        )}
        <PaginationFooter list={listing} />
      </section>
    </div>
  );
};

const PickupPointRow = ({
  canUpdate,
  canDelete,
  editing,
  onCancel,
  onDelete,
  onEdit,
  onUpdate,
  pending,
  point,
}: {
  canUpdate: boolean;
  canDelete: boolean;
  editing: boolean;
  onCancel: () => void;
  onDelete: () => void;
  onEdit: () => void;
  onUpdate: (payload: PointPayload) => SaveResult;
  pending: boolean;
  point: AdminPickupPointResponse;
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
        <td className="p-4 @max-5xl:block" colSpan={7} ref={editorRef}>
          <PickupPointForm
            disabled={pending}
            onCancel={onCancel}
            onSubmit={onUpdate}
            point={point}
            submitText="Сохранить"
          />
        </td>
      </tr>
    );
  }

  return (
    <tr className="border-border border-t align-top @max-5xl:grid @max-5xl:grid-cols-2 @max-5xl:items-start @max-5xl:gap-3 @max-5xl:p-3 @xl:grid-cols-4">
      <TableCell label="Город" className="@max-5xl:col-span-2">{point.city}</TableCell>
      <TableCell label="Название и адрес" className="@max-5xl:col-span-2">
        <p className="font-bold">{point.name}</p>
        <p className="text-text-muted mt-1 text-xs">{point.address}</p>
      </TableCell>
      <TableCell label="Режим" className="max-w-64 whitespace-normal">{point.working_hours || "Общий график"}</TableCell>
      <TableCell label="Телефон">{point.phone ? formatPhoneMask(point.phone) : "-"}</TableCell>
      <TableCell label="Сортировка" className="tabular-nums">{point.sort_order}</TableCell>
      <TableCell label="Активность">
        <StatusPill active={point.is_active} />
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

const PickupPointForm = ({
  disabled,
  onCancel,
  onSubmit,
  point,
  submitText,
}: {
  disabled: boolean;
  onCancel?: () => void;
  onSubmit: (payload: PointPayload) => SaveResult;
  point?: AdminPickupPointResponse;
  submitText: string;
}) => {
  const { schedule: generalSchedule } = useDynamicStoreInfo();
  const original = pointSchedule(point);
  const legacy = !original && point?.working_hours;
  const initialMode = original ? "custom" : legacy ? "text" : "general";
  const [mode, setMode] = useState(initialMode);
  const [draft, setDraft] = useState<DayScheduleItem[] | null>(original);
  const schedule = mode === "custom" ? draft ?? generalSchedule ?? DEFAULT_DAYS : null;
  const hoursChanged = mode !== initialMode || JSON.stringify(schedule) !== JSON.stringify(original);
  const [location, setLocation] = useState({
    city: point?.city ?? "", address: point?.address ?? "",
    latitude: point?.latitude ?? null, longitude: point?.longitude ?? null,
  });
  const coordinatesChanged = location.latitude !== (point?.latitude ?? null)
    || location.longitude !== (point?.longitude ?? null);
  const changes = useFormChanges(point?.id, hoursChanged || coordinatesChanged);
  const editLocation = (patch: { city?: string; address?: string }) => {
    const next = { ...location, ...patch };
    const originalAddress = next.city === point?.city && next.address === point.address;
    setLocation({ ...next, latitude: originalAddress ? point.latitude ?? null : null,
      longitude: originalAddress ? point.longitude ?? null : null });
  };
  return (
  <form {...changes.bindings} className={`mt-4 grid gap-3 scroll-mt-24 md:grid-cols-2 xl:grid-cols-4 ${point ? "max-w-[calc(100vw-4rem)] md:max-w-none" : ""}`} onSubmit={changes.submit(event =>
    onSubmit({ ...getPickupPointPayload(new FormData(event.currentTarget), schedule),
      latitude: location.latitude, longitude: location.longitude })
  )}>
    <AddressInput admin value={location.city} label="Город" name="city" onChange={city => editLocation({ city })}
      onSelect={item => { editLocation({ city: item.city }); changes.bindings.onChange(); }} />
    <Input defaultValue={point?.name} label="Название" name="name" required />
    <AddressInput admin value={location.address} label="Адрес" name="address" city={location.city}
      onChange={address => editLocation({ address })}
      onSelect={item => {
        setLocation({ city: item.city, address: addressLine(item),
          latitude: item.latitude?.toFixed(6) ?? null, longitude: item.longitude?.toFixed(6) ?? null });
        changes.bindings.onChange();
      }} />
    <Input defaultValue={point?.external_1c_id ?? undefined} label="Код склада 1С" name="external_1c_id" />
    <label className="min-w-0">
      <span className="mb-2 block text-sm font-bold">График работы</span>
      <select
        className="border-border bg-bg-primary focus:border-accent-primary h-11 w-full rounded-lg border px-3 text-sm outline-none"
        value={mode}
        onChange={event => {
          const next = event.target.value;
          if (next === "custom" && !draft) setDraft(generalSchedule?.length === 7 ? generalSchedule : DEFAULT_DAYS);
          setMode(next);
        }}
      >
        <option value="general">Общий график магазина</option>
        <option value="custom">Свой график точки</option>
        {legacy && <option value="text">Ранее указанный режим</option>}
      </select>
    </label>
    <Input defaultValue={point?.phone ?? undefined} label="Телефон" name="phone" />
    <Input
      defaultValue={point ? String(point.sort_order) : "0"}
      label="Сортировка"
      min="0"
      name="sort_order"
      step="1"
      type="number"
    />
    <SelectBoolean defaultValue={point?.is_active ?? true} label="Активность" name="is_active" />
    {schedule && (
      <div className="col-span-full min-w-0">
        <WeeklyScheduleEditor title="График работы точки" schedule={schedule} onChange={setDraft} />
      </div>
    )}
    {mode === "text" && legacy && (
      <Input defaultValue={legacy} label="Режим работы" name="working_hours" />
    )}
    <label className="md:col-span-2 xl:col-span-4">
      <span className="mb-2 block text-sm font-bold">Описание</span>
      <input
        className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
        defaultValue={point?.description ?? undefined}
        name="description"
      />
    </label>
    <ReadySubmit
      className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:opacity-60"
      disabled={disabled || (!!point && !changes.changed && !hoursChanged && !coordinatesChanged)}
      type="submit"
    >
      <Save size={16} />
      {submitText}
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
}) => {
  const isPhone = name === "phone" || type === "tel";
  const [val, setVal] = useState(defaultValue ?? "");

  return (
    <label className="block">
      <span className="mb-2 block text-sm font-bold">{label}</span>
      {isPhone ? (
        <PhoneInput name={name} defaultValue={defaultValue ?? ""} required={required} />
      ) : (
        <input
          className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
          name={name}
          autoComplete={name === "city" ? "off" : undefined}
          required={required}
          min={min}
          step={step}
          type={type}
          value={val}
          onChange={(e) => setVal(e.target.value)}
        />
      )}
    </label>
  );
};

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
const getPickupPointPayload = (formData: FormData, schedule: DayScheduleItem[] | null) => ({
  schedule,
  external_1c_id: getNullableFormValue(formData, "external_1c_id"),
  address: getRequiredFormValue(formData, "address"),
  city: getRequiredFormValue(formData, "city"),
  description: getNullableFormValue(formData, "description"),
  is_active: formData.get("is_active") === "true",
  name: getRequiredFormValue(formData, "name"),
  phone: formData.get("phone") ? normalizePhoneNumber(getRequiredFormValue(formData, "phone")) || null : null,
  sort_order: getNumberFormValue(formData, "sort_order"),
  working_hours: getNullableFormValue(formData, "working_hours"),
});
