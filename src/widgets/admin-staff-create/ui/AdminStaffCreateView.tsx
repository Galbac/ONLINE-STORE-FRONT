"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { StaffStoreField, type StaffStores } from "@/features/staff-store";
import { useFormChanges } from "@/shared/lib/useFormChanges";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Eye, EyeOff, Save } from "lucide-react";
import { adminStaffApi, permissionLabel, type AdminRoleResponse } from "@/entities/admin-staff";
import { ROUTES } from "@/shared/config";
import { getAdminErrorMessage } from "@/shared/api";
import { PhoneInput } from "@/shared/ui/phone-input";
import { isStaffPhone, normalizePhoneNumber } from "@/shared/lib/format/phone";
import { isValidPassword } from "@/shared/lib/password";

interface AdminStaffCreateViewProps {
  roles: AdminRoleResponse[];
  stores: StaffStores;
  actorStore?: number | null;
}

export const AdminStaffCreateView = ({ roles, stores, actorStore }: AdminStaffCreateViewProps) => {
  const changes = useFormChanges(null);
  const [selectedRoleCode, setSelectedRoleCode] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setIsReady(true); }, []);

  const selectedRole = useMemo(() => {
    return roles.find((role) => role.code === selectedRoleCode) ?? null;
  }, [roles, selectedRoleCode]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>, leaving: boolean) => {
    event.preventDefault();
    if (!isReady || isPending) return;
    const formData = new FormData(event.currentTarget);
    const phone = getRequiredFormValue(formData, "phone");
    const password = formData.get("password");
    if (!isStaffPhone(phone)) {
      setError("Проверьте номер телефона сотрудника. Введите от 5 до 15 цифр.");
      return;
    }
    if (!selectedRole) {
      setError("Выберите роль сотрудника.");
      return;
    }
    if (typeof password !== "string" || Array.from(password).length > 255) {
      setError("Пароль должен содержать не более 255 символов.");
      return;
    }
    if (!isValidPassword(password)) {
      setError("Пароль должен содержать не менее 8 символов, цифру, заглавную и строчную буквы.");
      return;
    }

    if (!stores && !actorStore) return;
    setIsPending(true);
    setError(null);

    return adminStaffApi
      .create({
        email: getNullableFormValue(formData, "email"),
        is_active: formData.get("is_active") === "true",
        name: getRequiredFormValue(formData, "name"),
        password,
        phone: normalizePhoneNumber(phone),
        role: selectedRole.code,
        assigned_pickup_point_id: actorStore ?? (Number(formData.get("assigned_pickup_point_id")) || null),
      })
      .then((staff) => {
        if (!leaving) window.location.assign(ROUTES.ADMIN_STAFF_DETAILS(staff.id));
        return true;
      })
      .catch((err: unknown) => {
        setError(getAdminErrorMessage(err, "Не удалось создать сотрудника. Проверьте поля и права доступа."));
      })
      .finally(() => {
        setIsPending(false);
      });
  };

  return (
    <div className="space-y-6">
      <section className="shift-list-head shift-record-head">
        <Link
          className="text-text-secondary hover:text-accent-primary inline-flex items-center gap-2 text-sm font-bold transition"
          href={ROUTES.ADMIN_STAFF}
          prefetch={false}
        >
          <ArrowLeft size={16} />
          Сотрудники
        </Link>
        <h1 className="text-text-primary mt-3 text-2xl font-bold sm:text-3xl">
          Создание сотрудника
        </h1>
        <p className="text-text-secondary mt-2">
          Укажите контакты, пароль, роль и активность учетной записи.
        </p>
      </section>

      {error ? <Alert tone="error">{error}</Alert> : null}

      <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <form {...changes.bindings}
          onChangeCapture={() => setError(null)}
          aria-busy={!isReady || isPending}
          className="border-border bg-bg-primary shadow-soft rounded-lg border p-5"
          onSubmit={changes.submit(handleSubmit)}
        >
          <fieldset className="grid min-w-0 gap-4 border-0 p-0 md:grid-cols-2" disabled={!isReady}>
            <Input label="Имя" name="name" required />
            <Input label="Телефон" name="phone" required type="tel" />
            <Input label="Электронная почта" name="email" type="email" />
            <div>
              <Input label="Пароль" name="password" required type="password" />
              <p id="staff-password-help" className="mt-1 text-xs leading-5 text-text-secondary">От 8 символов. Добавьте цифру, заглавную и строчную буквы.</p>
            </div>
            <label className="block">
              <span className="mb-2 block text-sm font-bold">Роль</span>
              <select
                className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
                name="role"
                onChange={(event) => {
                  setSelectedRoleCode(event.target.value);
                }}
                required
                value={selectedRoleCode}
              >
                <option value="" disabled>Выберите роль</option>
                {roles.map((role) => (
                  <option key={role.code} value={role.code}>
                    {role.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-bold">Активность</span>
              <select
                className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
                defaultValue="true"
                name="is_active"
              >
                <option value="true">Активен</option>
                <option value="false">Неактивен</option>
              </select>
            </label>
            <div className="md:col-span-2">
              <StaffStoreField stores={stores} value={actorStore ?? null} locked={actorStore != null} creating />
            </div>
          </fieldset>

          <div className="mt-5 flex flex-wrap gap-3">
            <ReadySubmit check={form => {
                const data = new FormData(form);
                return isStaffPhone(getRequiredFormValue(data, "phone")) && isValidPassword(String(data.get("password") ?? ""));
              }}
              className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:opacity-60"
              disabled={!isReady || isPending || roles.length === 0 || (!stores && !actorStore)}
              type="submit"
            >
              <Save size={16} />
              {isReady ? "Создать сотрудника" : "Загрузка формы…"}
            </ReadySubmit>
            <Link
              className="border-border hover:bg-bg-hover inline-flex h-11 items-center justify-center rounded-lg border px-4 text-sm font-bold transition"
              href={ROUTES.ADMIN_STAFF}
              prefetch={false}
            >
              Отмена
            </Link>
          </div>
        </form>

        <RolePermissionsCard role={selectedRole} />
      </section>
    </div>
  );
};

const RolePermissionsCard = ({ role }: { role: AdminRoleResponse | null }) => {
  return (
    <section className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
      <h2 className="text-text-primary text-lg font-bold">Права роли</h2>
      {role ? (
        <>
          <p className="text-text-secondary mt-2 text-sm">{role.description}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {role.permissions.length > 0 ? (
              role.permissions.map((permission) => (
                <span
                  className="border-border bg-bg-secondary rounded-lg border px-2.5 py-1 text-xs font-bold"
                  key={permission}
                >
                  {permissionLabel(permission)}
                </span>
              ))
            ) : (
              <p className="text-text-secondary text-sm">Для роли не заданы права.</p>
            )}
          </div>
        </>
      ) : (
        <p className="text-text-secondary mt-2 text-sm">Выберите роль, чтобы посмотреть права сотрудника.</p>
      )}
    </section>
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
  const secret = type === "password";
  const [visible, setVisible] = useState(false);
  const [val, setVal] = useState(defaultValue ?? "");

  return (
    <div className="min-w-0">
      {isPhone ? (
        <label className="block">
          <span className="mb-2 block text-sm font-bold">{label}</span>
          <PhoneInput name={name} defaultValue={defaultValue ?? ""} required={required} />
        </label>
      ) : (
        <>
          <label htmlFor={`staff-${name}`} className="mb-2 block text-sm font-bold">{label}</label>
          <div className="relative" onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setVisible(false);
          }}>
            <input
              id={`staff-${name}`}
              className={`border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none${secret ? " pr-12" : ""}`}
              name={name}
              required={required}
              minLength={name === "name" ? 2 : undefined}
              maxLength={name === "name" ? 100 : name === "password" ? 255 : undefined}
              type={secret && visible ? "text" : type}
              autoComplete={secret ? "new-password" : undefined}
              aria-describedby={secret ? "staff-password-help" : undefined}
              value={val}
              onChange={(e) => setVal(e.target.value)}
            />
            {secret && (
              <button type="button" className="absolute right-0 top-0 grid size-11 place-items-center rounded-lg text-text-secondary"
                aria-label={visible ? "Скрыть пароль" : "Показать пароль"}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setVisible((old) => !old)}>
                {visible ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
};

const Alert = ({ children, tone }: { children: ReactNode; tone: "error" | "success" }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const alert = ref.current;
    if (!alert) return;
    alert.focus({ preventScroll: true });
    const bounds = alert.getBoundingClientRect();
    if (bounds.top < 96 || bounds.bottom > window.innerHeight) {
      alert.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [children]);
  return (
    <div
      ref={ref}
      role={tone === "error" ? "alert" : "status"}
      aria-atomic="true"
      tabIndex={-1}
      className={
        tone === "success"
          ? "border-border bg-bg-primary text-success rounded-lg border scroll-mt-24 p-4 text-sm font-bold"
          : "border-border bg-bg-primary text-error rounded-lg border scroll-mt-24 p-4 text-sm font-bold"
      }
    >
      {children}
    </div>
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
