"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { AdminSection } from "@/shared/ui/AdminSection";
import { useFormChanges } from "@/shared/lib/useFormChanges";
import { StaffStoreField, storeName, type StaffStores } from "@/features/staff-store";
import { confirmAction } from "@/shared/ui/action-dialog";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Save, Trash2, UserX } from "lucide-react";
import {
  adminStaffApi,
  permissionLabel,
  type AdminRoleResponse,
  type AdminStaffDetailResponse,
} from "@/entities/admin-staff";
import { ROUTES } from "@/shared/config";
import type { AdminMeResponse } from "@/entities/admin-auth";
import { getAdminErrorMessage } from "@/shared/api";
import { PhoneInput } from "@/shared/ui/phone-input";
import { formatPhoneMask, isStaffPhone, normalizePhoneNumber } from "@/shared/lib/format/phone";

interface AdminStaffDetailsViewProps {
  currentUser: AdminMeResponse;
  initialStaff: AdminStaffDetailResponse;
  roles: AdminRoleResponse[];
  stores: StaffStores;
}

type PendingAction = "deactivate" | "delete" | "role" | "update";

export const AdminStaffDetailsView = ({ currentUser, initialStaff, roles, stores }: AdminStaffDetailsViewProps) => {
  const router = useRouter();
  const [staff, setStaff] = useState(initialStaff);
  useEffect(() => { setStaff(initialStaff); }, [initialStaff]);
  const changes = useFormChanges(`${staff.id}:${staff.is_active}:${staff.assigned_pickup_point_id ?? null}`);
  const roleChanges = useFormChanges(staff.role);
  const [selectedRoleCode, setSelectedRoleCode] = useState<string>(initialStaff.role);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const can = (permission: string) => currentUser.role === "admin" || currentUser.permissions.includes(permission);
  const canUpdate = can("admin:staff:update") && (staff.role !== "admin" || currentUser.role === "admin");
  const canChangeRole = can("admin:staff:change_role") && staff.id !== currentUser.id;
  const canDelete = can("admin:staff:delete") && staff.id !== currentUser.id;

  const currentRole = useMemo(() => {
    return roles.find((role) => role.code === staff.role) ?? null;
  }, [roles, staff.role]);

  const selectedRole = useMemo(() => {
    return roles.find((role) => role.code === selectedRoleCode) ?? currentRole;
  }, [currentRole, roles, selectedRoleCode]);

  const permissions =
    staff.permissions && staff.permissions.length > 0
      ? staff.permissions
      : (currentRole?.permissions ?? []);

  const runAction = async (action: PendingAction, handler: () => Promise<void>): Promise<boolean | void> => {
    setPendingAction(action);
    setMessage(null);
    setError(null);

    try {
      await handler();
      if (action !== "delete") router.refresh();
      return true;
    } catch (err: unknown) {
      setError(getAdminErrorMessage(err, "Операция не выполнена. Проверьте данные или войдите заново."));
    } finally {
      setPendingAction(null);
    }
  };

  const handleUpdate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const phone = getRequiredFormValue(formData, "phone");
    if (!isStaffPhone(phone)) {
      setError("Проверьте номер телефона сотрудника. Введите от 5 до 15 цифр.");
      return;
    }

    const storeId = formData.has("assigned_pickup_point_id")
      ? Number(formData.get("assigned_pickup_point_id")) || null
      : staff.assigned_pickup_point_id;
    const storeChanged = storeId !== (staff.assigned_pickup_point_id ?? null) && storeId !== undefined;
    if (storeChanged && !await confirmAction(
      storeId === null
        ? `Открыть заказы всех магазинов?\nСотрудник ${staff.name} увидит заказы сети в пределах своей роли.`
        : `Изменить магазин сотрудника?\n${staff.name} · ${storeName(stores, storeId)}. Заказы других магазинов больше не будут доступны.`,
    )) return false;

    return runAction("update", async () => {
      const response = await adminStaffApi.update(staff.id, {
        ...(storeChanged ? { assigned_pickup_point_id: storeId } : {}),
        email: getNullableFormValue(formData, "email"),
        is_active: formData.get("is_active") === "true",
        name: getRequiredFormValue(formData, "name"),
        phone: normalizePhoneNumber(phone),
      });

      setStaff(response);
      setMessage("Данные сотрудника сохранены.");
    });
  };

  const handleRoleChange = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);

    return runAction("role", async () => {
      const response = await adminStaffApi.changeRole(staff.id, {
        role: getRequiredFormValue(formData, "role"),
      });

      setStaff(response);
      setSelectedRoleCode(response.role);
      setMessage("Роль сотрудника изменена.");
    });
  };

  const handleDeactivate = (): void => {
    void runAction("deactivate", async () => {
      const response = await adminStaffApi.update(staff.id, {
        is_active: false,
      });

      setStaff(response);
      setMessage("Сотрудник деактивирован.");
    });
  };

  const handleDelete = async (): Promise<void> => {
    if (!await confirmAction("Удалить сотрудника? Действие нельзя отменить.")) {
      return;
    }

    void runAction("delete", async () => {
      await adminStaffApi.delete(staff.id);
      window.location.assign(ROUTES.ADMIN_STAFF);
    });
  };

  return (
    <div className="space-y-6">
      <section className="shift-list-head shift-record-head flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            className="text-text-secondary hover:text-accent-primary inline-flex items-center gap-2 text-sm font-bold transition"
            href={ROUTES.ADMIN_STAFF}
            prefetch={false}
          >
            <ArrowLeft size={16} />
            Сотрудники
          </Link>
          <h1 className="text-text-primary mt-3 text-2xl font-bold sm:text-3xl">{staff.name}</h1>
          <p className="text-text-secondary mt-2">
            ID {staff.id} · создан {formatDate(staff.created_at)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <StatusPill active={staff.is_active} falseLabel="Неактивен" trueLabel="Активен" />
          <StatusPill
            active={!staff.is_blocked}
            falseLabel="Заблокирован"
            trueLabel="Не заблокирован"
          />
        </div>
      </section>

      {message ? <Alert tone="success">{message}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}

      <section className="shift-facts grid grid-cols-2 gap-2 md:grid-cols-3 md:gap-4">
        <SummaryCard label="Роль" value={currentRole?.name ?? staff.role} />
        <SummaryCard label="Права" value={permissions.length.toLocaleString("ru-RU")} />
        <SummaryCard label="Последний вход" value={formatNullableDate(staff.last_login_at)} />
      </section>

      <section className="grid grid-cols-1 gap-6 [overflow-wrap:anywhere] xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <Card title="Данные сотрудника">
            <div className="grid gap-4 md:grid-cols-2">
              <DetailRow label="Имя" value={staff.name} />
              <DetailRow label="Телефон" value={formatPhoneMask(staff.phone)} />
              <DetailRow label="Электронная почта" value={staff.email ?? "-"} />
              <DetailRow label="Магазин" value={storeName(stores, staff.assigned_pickup_point_id)} />
              <DetailRow label="Роль" value={currentRole?.name ?? staff.role} />
              <DetailRow label="Активность" value={staff.is_active ? "Активен" : "Неактивен"} />
              <DetailRow
                label="Блокировка"
                value={staff.is_blocked ? "Заблокирован" : "Не заблокирован"}
              />
              <DetailRow label="Создан" value={formatDate(staff.created_at)} />
              <DetailRow label="Обновлен" value={formatNullableDate(staff.updated_at)} />
            </div>
          </Card>

          <Card title="Права">
            {permissions.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {permissions.map((permission) => (
                  <span
                    className="border-border bg-bg-secondary rounded-lg border px-2.5 py-1 text-xs font-bold"
                    key={permission}
                  >
                    {permissionLabel(permission)}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-text-secondary">Для роли не заданы права.</p>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Редактирование">
            <form {...changes.bindings} className="space-y-3" onChangeCapture={() => setError(null)} onSubmit={changes.submit(handleUpdate)}>
              <fieldset className="space-y-3" disabled={!canUpdate || pendingAction !== null}>
              <Input defaultValue={staff.name} label="Имя" name="name" required />
              <Input defaultValue={staff.phone} label="Телефон" name="phone" required />
              <StaffStoreField stores={stores} value={staff.assigned_pickup_point_id ?? null}
                locked={currentUser.id === staff.id || currentUser.assigned_pickup_point_id != null} />
              <Input defaultValue={staff.email ?? ""} label="Электронная почта" name="email" type="email" />
              <label className="block">
                <span className="mb-2 block text-sm font-bold">Активность</span>
                <select
                  className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
                  key={String(staff.is_active)}
                  defaultValue={String(staff.is_active)}
                  name="is_active"
                >
                  <option value="true">Активен</option>
                  <option value="false">Неактивен</option>
                </select>
              </label>
              <SubmitButton disabled={!changes.changed || pendingAction === "update"} icon={<Save size={16} />}>
                Сохранить
              </SubmitButton>
              </fieldset>
            </form>
          </Card>

          {canChangeRole ? (
          <Card title="Смена роли">
            <form {...roleChanges.bindings} className="space-y-3" onSubmit={roleChanges.submit(handleRoleChange)}>
              <label className="block">
                <span className="mb-2 block text-sm font-bold">Роль</span>
                <select
                  className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
                  name="role"
                  onChange={(event) => {
                    setSelectedRoleCode(event.target.value);
                  }}
                  value={selectedRoleCode}
                >
                  {roles.map((role) => (
                    <option key={role.code} value={role.code}>
                      {role.name}
                    </option>
                  ))}
                </select>
              </label>
              <SubmitButton disabled={selectedRoleCode === staff.role || pendingAction !== null} icon={<Save size={16} />}>
                Сменить роль
              </SubmitButton>
            </form>
            <RolePreview role={selectedRole} />
          </Card>
          ) : null}

          <Card title="Опасная зона">
            <div className="space-y-3">
              <button
                className="border-border hover:bg-bg-hover inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border px-4 text-sm font-bold transition disabled:opacity-60"
                disabled={pendingAction !== null || !staff.is_active || !canUpdate || changes.changed}
                onClick={handleDeactivate}
                type="button"
              >
                <UserX size={16} />
                Деактивировать
              </button>
              {staff.is_active && canUpdate && changes.changed && (
                <p className="text-text-secondary text-sm">Перед деактивацией сохраните изменения в разделе «Редактирование».</p>
              )}
              {canDelete ? <button
                className="bg-error inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-60"
                disabled={pendingAction !== null}
                onClick={handleDelete}
                type="button"
              >
                <Trash2 size={16} />
                Удалить
              </button> : null}
            </div>
          </Card>
        </div>
      </section>
    </div>
  );
};

const RolePreview = ({ role }: { role: AdminRoleResponse | null }) => {
  if (!role) {
    return <p className="text-text-secondary mt-3 text-sm">Роль не выбрана.</p>;
  }

  return (
    <div className="border-border mt-4 border-t pt-4">
      <p className="text-text-primary text-sm font-bold">{role.name}</p>
      <p className="text-text-secondary mt-1 text-sm">{role.description}</p>
      <p className="text-text-muted mt-2 text-xs">
        Прав доступа: {role.permissions.length.toLocaleString("ru-RU")}
      </p>
    </div>
  );
};

const Card = ({ children, title, initiallyOpen }: { children: ReactNode; title: string; initiallyOpen?: boolean }) => (
  <AdminSection title={title} initiallyOpen={initiallyOpen ?? false} className="shift-product-part min-w-0">
    {children}
  </AdminSection>
);

const SummaryCard = ({ label, value }: { label: string; value: string }) => {
  return (
    <article className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
      <p className="text-text-secondary text-sm">{label}</p>
      <p className="text-text-primary mt-2 text-2xl font-bold break-words">{value}</p>
    </article>
  );
};

const DetailRow = ({ label, value }: { label: string; value: string }) => {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2 text-sm sm:gap-4">
      <span className="text-text-muted">{label}</span>
      <span className="text-text-primary text-right font-bold">{value}</span>
    </div>
  );
};

const Input = ({
  defaultValue,
  label,
  name,
  required = false,
  type = "text",
}: {
  defaultValue?: string;
  label: string;
  name: string;
  required?: boolean;
  type?: string;
}) => {
  const isPhone = type === "tel" || name === "phone";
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
          required={required}
          minLength={name === "name" ? 2 : undefined}
          maxLength={name === "name" ? 100 : undefined}
          type={type}
          value={val}
          onChange={(e) => setVal(e.target.value)}
        />
      )}
    </label>
  );
};

const SubmitButton = ({
  children,
  disabled,
  icon,
}: {
  children: ReactNode;
  disabled: boolean;
  icon: ReactNode;
}) => {
  return (
    <ReadySubmit check={form => !form.elements.namedItem("phone") || isStaffPhone(String(new FormData(form).get("phone") ?? ""))}
      className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:opacity-60"
      disabled={disabled}
      type="submit"
    >
      {icon}
      {children}
    </ReadySubmit>
  );
};

const Alert = ({ children, tone }: { children: ReactNode; tone: "error" | "success" }) => {
  return (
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
};

const StatusPill = ({
  active,
  falseLabel,
  trueLabel,
}: {
  active: boolean;
  falseLabel: string;
  trueLabel: string;
}) => {
  return (
    <span
      className={
        active
          ? "text-success inline-flex rounded-lg bg-green-50 px-2.5 py-1 text-xs font-bold"
          : "text-error inline-flex rounded-lg bg-red-50 px-2.5 py-1 text-xs font-bold"
      }
    >
      {active ? trueLabel : falseLabel}
    </span>
  );
};

const getRequiredFormValue = (formData: FormData, key: string): string => {
  const value = formData.get(key);

  return typeof value === "string" ? value.trim() : "";
};

const getNullableFormValue = (formData: FormData, key: string): string | null => {
  const value = getRequiredFormValue(formData, key);

  return value || null;
};

const formatNullableDate = (value?: string | null): string => {
  return value ? formatDate(value) : "-";
};

const formatDate = (value: string): string => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
};
