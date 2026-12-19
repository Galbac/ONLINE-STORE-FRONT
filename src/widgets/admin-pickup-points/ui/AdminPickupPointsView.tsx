"use client";

import { useRouter } from "next/navigation";
import { useFormChanges } from "@/shared/lib/useFormChanges";
import { confirmAction } from "@/shared/ui/action-dialog";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Edit2, Save, Trash2, X } from "lucide-react";
import {
  adminDeliveryApi,
  type AdminPickupPointListResponse,
  type AdminPickupPointResponse,
} from "@/entities/admin-delivery";
import { ROUTES } from "@/shared/config";
import { AdminTableCell as TableCell } from "@/shared/ui";
import { getAdminErrorMessage } from "@/shared/api";
import { formatPhoneMask, handlePhoneInputChange, normalizePhoneNumber } from "@/shared/lib/format/phone";
import { DeliveryTabs } from "@/widgets/admin-delivery-settings";
import { DeliveryCreatePanel, Filters, Pagination, type AdminDeliveryFilters } from "@/widgets/admin-delivery-zones";

interface AdminPickupPointsViewProps {
  canUpdate: boolean;
  canDelete: boolean;
  filters: AdminDeliveryFilters;
  pickupPoints: AdminPickupPointListResponse;
}

export const AdminPickupPointsView = ({
  canUpdate,
  canDelete,
  filters,
  pickupPoints: initialPickupPoints,
}: AdminPickupPointsViewProps) => {
  const router = useRouter();
  const [updated, setUpdated] = useState<{ initial: AdminPickupPointListResponse; data: AdminPickupPointListResponse } | null>(null);
  const listing = updated?.initial === initialPickupPoints ? updated.data : initialPickupPoints;
  const pickupPoints = listing.items;
  const [editingPointId, setEditingPointId] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<number | "create" | null>(null);
  const [createFormKey, setCreateFormKey] = useState(0);

  const refreshList = async (): Promise<void> => {
    try {
      const response = await adminDeliveryApi.getPickupPoints({
        ...(filters.city ? { city: filters.city } : {}),
        ...(filters.is_active ? { is_active: filters.is_active } : {}),
        ...(filters.q ? { q: filters.q } : {}),
        page: String(listing.page),
        limit: String(listing.limit),
        include_deleted: "false",
      });
      if (response.page > Math.max(1, response.pages)) {
        const url = new URL(window.location.href);
        url.searchParams.set("page", String(Math.max(1, response.pages)));
        router.replace(url.pathname + url.search, { scroll: false });
        return;
      }
      setUpdated({ initial: initialPickupPoints, data: response });
    } catch (reason: unknown) {
      setError(`Изменения сохранены, но список не обновлён: ${getAdminErrorMessage(reason, "Обновите страницу.")}`);
    }
  };

  const handleCreate = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setPendingId("create");
    setMessage(null);
    setError(null);

    void adminDeliveryApi
      .createPickupPoint(getPickupPointPayload(formData))
      .then(async () => {
        form.reset();
        setCreateFormKey(value => value + 1);
        await refreshList();
        setMessage("Точка самовывоза создана.");
      })
      .catch((err: unknown) => setError(getAdminErrorMessage(err, "Не удалось создать точку самовывоза.")))
      .finally(() => setPendingId(null));
  };

  const handleUpdate = (event: FormEvent<HTMLFormElement>, pointId: number): void => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setPendingId(pointId);
    setMessage(null);
    setError(null);

    void adminDeliveryApi
      .updatePickupPoint(pointId, getPickupPointPayload(formData))
      .then(async () => {
        await refreshList();
        setEditingPointId(null);
        setMessage("Точка самовывоза сохранена.");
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
      <DeliveryTabs />
      <section>
        <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Точки самовывоза</h1>
        <p className="text-text-secondary mt-2 hidden md:block">
          Адреса, график работы, контакты, координаты и активность пунктов.
        </p>
      </section>

      {message ? <Alert tone="success">{message}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}

      <Filters filters={filters} route={ROUTES.ADMIN_DELIVERY_PICKUP_POINTS} />

      <DeliveryCreatePanel title="Создание точки">
        <PickupPointForm
          key={createFormKey}
          disabled={pendingId === "create"}
          onSubmit={handleCreate}
          submitText="Создать"
        />
      </DeliveryCreatePanel>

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
                  <TableHeader>Координаты</TableHeader>
                  <TableHeader>Активность</TableHeader>
                  <TableHeader>Действия</TableHeader>
                </tr>
              </thead>
              <tbody className="@max-5xl:block">
                {pickupPoints.map((point) => (
                  <PickupPointRow
                    canUpdate={canUpdate}
                    canDelete={canDelete}
                    editing={editingPointId === point.id}
                    key={point.id}
                    onCancel={() => setEditingPointId(null)}
                    onDelete={() => handleDelete(point.id)}
                    onEdit={() => setEditingPointId(point.id)}
                    onUpdate={(event) => handleUpdate(event, point.id)}
                    pending={pendingId === point.id}
                    point={point}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-text-secondary p-5">Точки самовывоза не найдены.</p>
        )}
        <Pagination
          filters={filters}
          page={listing.page}
          pages={listing.pages}
          route={ROUTES.ADMIN_DELIVERY_PICKUP_POINTS}
        />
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
  onUpdate: (event: FormEvent<HTMLFormElement>) => void;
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
            onSubmit={onUpdate}
            point={point}
            submitText="Сохранить"
          />
          <button
            className="text-text-secondary hover:text-accent-primary mt-3 inline-flex items-center gap-2 text-sm font-bold"
            onClick={onCancel}
            type="button"
          >
            <X size={16} />
            Отмена
          </button>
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
      <TableCell label="Режим">{point.working_hours ?? "-"}</TableCell>
      <TableCell label="Телефон">{point.phone ? formatPhoneMask(point.phone) : "-"}</TableCell>
      <TableCell label="Координаты">
        {point.latitude && point.longitude ? `${point.latitude}, ${point.longitude}` : "-"}
      </TableCell>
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
  onSubmit,
  point,
  submitText,
}: {
  disabled: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  point?: AdminPickupPointResponse;
  submitText: string;
}) => {
  const changes = useFormChanges(point);
  return (
  <form {...changes.bindings} className={`mt-4 grid gap-3 scroll-mt-24 md:grid-cols-2 xl:grid-cols-4 ${point ? "max-w-[calc(100vw-4rem)] md:max-w-none" : ""}`} onSubmit={onSubmit}>
    <Input defaultValue={point?.city} label="Город" name="city" required />
    <Input defaultValue={point?.name} label="Название" name="name" required />
    <Input defaultValue={point?.address} label="Адрес" name="address" required />
    <Input defaultValue={point?.external_1c_id ?? undefined} label="Код склада 1С" name="external_1c_id" />
    <Input
      defaultValue={point?.working_hours ?? undefined}
      label="Режим работы"
      name="working_hours"
    />
    <Input defaultValue={point?.phone ?? undefined} label="Телефон" name="phone" />
    <Input defaultValue={point?.latitude ?? undefined} label="Широта" name="latitude" />
    <Input defaultValue={point?.longitude ?? undefined} label="Долгота" name="longitude" />
    <Input
      defaultValue={point ? String(point.sort_order) : "0"}
      label="Сортировка"
      min="0"
      name="sort_order"
      step="1"
      type="number"
    />
    <SelectBoolean defaultValue={point?.is_active ?? true} label="Активность" name="is_active" />
    <label className="md:col-span-2 xl:col-span-4">
      <span className="mb-2 block text-sm font-bold">Описание</span>
      <input
        className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
        defaultValue={point?.description ?? undefined}
        name="description"
      />
    </label>
    <button
      className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:opacity-60"
      disabled={disabled || (!!point && !changes.changed)}
      type="submit"
    >
      <Save size={16} />
      {submitText}
    </button>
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
  const [val, setVal] = useState(() => (defaultValue && isPhone ? formatPhoneMask(defaultValue) : defaultValue ?? ""));

  return (
    <label className="block">
      <span className="mb-2 block text-sm font-bold">{label}</span>
      <input
        className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
        name={name}
        required={required}
        min={min}
        step={step}
        type={isPhone ? "tel" : type}
        placeholder={isPhone ? "+7 (___) ___-__-__" : undefined}
        maxLength={isPhone ? 18 : undefined}
        autoComplete={isPhone ? "tel" : undefined}
        value={val}
        onChange={(e) => {
          if (isPhone) {
            setVal(handlePhoneInputChange(e.target.value, val));
          } else {
            setVal(e.target.value);
          }
        }}
        onFocus={() => {
          if (isPhone && !val) {
            setVal("+7 (");
          }
        }}
        onBlur={() => {
          if (isPhone && (val === "+7 (" || val === "+7")) {
            setVal("");
          }
        }}
      />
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
const getPickupPointPayload = (formData: FormData) => ({
  external_1c_id: getNullableFormValue(formData, "external_1c_id"),
  address: getRequiredFormValue(formData, "address"),
  city: getRequiredFormValue(formData, "city"),
  description: getNullableFormValue(formData, "description"),
  is_active: formData.get("is_active") === "true",
  latitude: getNullableFormValue(formData, "latitude"),
  longitude: getNullableFormValue(formData, "longitude"),
  name: getRequiredFormValue(formData, "name"),
  phone: formData.get("phone") ? normalizePhoneNumber(getRequiredFormValue(formData, "phone")) || null : null,
  sort_order: getNumberFormValue(formData, "sort_order"),
  working_hours: getNullableFormValue(formData, "working_hours"),
});
