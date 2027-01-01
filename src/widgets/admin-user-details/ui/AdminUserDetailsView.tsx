"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { confirmAction } from "@/shared/ui/action-dialog";
import type { AdminMeResponse } from "@/entities/admin-auth";
import { AdminSection } from "@/shared/ui/AdminSection";
import { Pagination } from "@/shared/ui/pagination";
import { useFormChanges } from "@/shared/lib/useFormChanges";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Copy, Lock, Mail, Phone, Save, Unlock } from "lucide-react";
import {
  adminUserApi,
  type AdminUserAddressResponse,
  type AdminUserDetailResponse,
  type AdminUserOrderShortResponse,
  type AdminUserOrdersResponse,
} from "@/entities/admin-user";
import { ROUTES } from "@/shared/config";
import { getAdminErrorMessage } from "@/shared/api";
import { PhoneInput } from "@/shared/ui/phone-input";
import { formatPhoneMask, isValidPhone, normalizePhoneNumber } from "@/shared/lib/format/phone";
import { toPriceFormat, formatDeliveryType } from "@/shared/lib/format";
import { OrderStatusBadge, PaymentStatusBadge } from "@/shared/ui";

interface AdminUserDetailsViewProps {
  currentUser: AdminMeResponse;
  initialOrders: AdminUserOrdersResponse;
  initialUser: AdminUserDetailResponse;
}

type PendingAction = "block" | "unblock" | "update";

const contactKey = (user: AdminUserDetailResponse) =>
  JSON.stringify([user.id, user.name, user.phone, user.email, user.is_active]);

export const AdminUserDetailsView = ({ currentUser, initialOrders, initialUser }: AdminUserDetailsViewProps) => {
  const [user, setUser] = useState(initialUser);
  useEffect(() => { setUser(initialUser); }, [initialUser]);
  const can = (permission: string) => currentUser.role === "admin" || currentUser.permissions.includes(permission);
  const canUpdate = !user.is_deleted && can("admin:users:update");
  const canBlock = !user.is_deleted && can("admin:users:block");
  const [draftBase, setDraftBase] = useState(initialUser);
  const changes = useFormChanges(contactKey(draftBase));
  const stale = changes.changed && contactKey(draftBase) !== contactKey(user);
  useEffect(() => {
    if (!changes.changed) setDraftBase(user);
  }, [user, changes.changed]);
  const orders = initialOrders;
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [feedbackAction, setFeedbackAction] = useState<PendingAction | null>(null);
  const mutationPending = useRef(false);

  const runAction = async (action: PendingAction, handler: () => Promise<void>): Promise<boolean | void> => {
    if (mutationPending.current) return;
    mutationPending.current = true;
    setFeedbackAction(action);
    setPendingAction(action);
    setMessage(null);
    setError(null);

    try {
      await handler();
      return true;
    } catch (err: unknown) {
      setError(getAdminErrorMessage(err, "Операция не выполнена. Проверьте данные или войдите заново."));
    } finally {
      mutationPending.current = false;
      setPendingAction(null);
    }
  };

  const handleUpdate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);

    if (!canUpdate || stale) return;
    const email = getNullableFormValue(formData, "email");
    const isActive = formData.get("is_active") === "true";
    const name = getRequiredFormValue(formData, "name");
    const phone = normalizePhoneNumber(getRequiredFormValue(formData, "phone"));
    const patch = {
      ...(email !== draftBase.email && { email }),
      ...(isActive !== draftBase.is_active && { is_active: isActive }),
      ...(name !== draftBase.name && { name }),
      ...(phone !== normalizePhoneNumber(draftBase.phone) && { phone }),
    };
    if (!Object.keys(patch).length) return Promise.resolve(true);
    return runAction("update", async () => {
      const response = await adminUserApi.update(user.id, patch);
      setUser(current => ({
        ...current,
        email: response.email === undefined ? current.email : response.email,
        is_active: response.is_active ?? current.is_active,
        name: response.name ?? current.name,
        phone: response.phone ?? current.phone,
      }));
    });
  };

  const changeAccess = async (block: boolean, reason?: string) => {
    if (!canBlock || user.is_blocked === block || mutationPending.current) return;
    const action = block ? "Заблокировать" : "Разблокировать";
    const result = block
      ? "Покупатель выйдет из аккаунта на всех устройствах и не сможет войти до разблокировки."
      : "Блокировка аккаунта будет снята.";
    if (!await confirmAction(
      `${action} покупателя?\n${user.name} · ${formatPhoneMask(user.phone)}\n${result}`,
      { accept: action, cancel: "Назад" },
    )) return;
    await runAction(block ? "block" : "unblock", async () => {
      const response = block
        ? await adminUserApi.block(user.id, reason ? { reason } : {})
        : await adminUserApi.unblock(user.id);
      setUser(current => ({ ...current, is_blocked: response.is_blocked }));
      setMessage(response.message);
    });
  };

  const handleBlock = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void changeAccess(true, getRequiredFormValue(new FormData(event.currentTarget), "reason"));
  };

  const feedback = (
    <>
      {message ? <Alert tone="success">{message}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
    </>
  );

  return (
    <div className="space-y-6">
      <section className="shift-list-head shift-record-head flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            prefetch={false}
            className="text-text-secondary hover:text-accent-primary inline-flex items-center gap-2 text-sm font-bold transition"
            href={ROUTES.ADMIN_USERS}
          >
            <ArrowLeft size={16} />
            Пользователи
          </Link>
          <h1 className="text-text-primary mt-3 break-words text-2xl font-bold sm:text-3xl">{user.name}</h1>
          <p className="text-text-secondary mt-2">
            ID {user.id} · зарегистрирован {formatDate(user.created_at)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {user.is_deleted ? (
            <span className="text-error text-sm font-bold">Удалён</span>
          ) : user.is_blocked ? (
            <StatusPill active={false} falseLabel="Заблокирован" trueLabel="Активен" />
          ) : (
            <StatusPill active={user.is_active} falseLabel="Неактивен" trueLabel="Активен" />
          )}
        </div>
      </section>

      <section className="shift-facts grid grid-cols-2 gap-2 md:grid-cols-3 md:gap-4">
        <SummaryCard label="Заказов без отмен" value={user.orders_count.toLocaleString("ru-RU")} />
        <SummaryCard label="Оплачено за вычетом возвратов" value={toPriceFormat(user.total_spent)} />
        <SummaryCard label="Адресов" value={user.addresses.length.toLocaleString("ru-RU")} />
      </section>

      <section className={canUpdate || canBlock ? "grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]" : "min-w-0"}>
        <div className="min-w-0 space-y-6">
          <Card title="Данные пользователя" initiallyOpen>
            {user.is_deleted ? <p className="text-text-secondary">Аккаунт удалён.</p> : (
              <div className="divide-border divide-y">
                <ContactRow phone value={user.phone} key={user.phone} />
                {user.email && <ContactRow value={user.email} key={user.email} />}
              </div>
            )}
          </Card>

          <Card title="Адреса">
            {user.addresses.length > 0 ? (
              <div className="grid gap-3 md:grid-cols-2">
                {user.addresses.map((address) => (
                  <AddressCard address={address} key={address.id} />
                ))}
              </div>
            ) : (
              <p className="text-text-secondary">Адреса не добавлены.</p>
            )}
          </Card>

          <Card title="История заказов">
            <OrdersTable orders={orders.items} canOpen={can("admin:orders:read")} />
            <div className="border-border mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <p className="text-text-secondary text-sm">
                {orders.total > 0
                  ? `${(orders.page - 1) * orders.limit + 1}-${Math.min(
                      orders.page * orders.limit,
                      orders.total,
                    )} из ${orders.total}`
                  : "0 из 0"}
              </p>
              <span className="text-text-muted text-sm">
                Страница {orders.page} из {orders.pages || 1}
              </span>
              <Pagination label="Страницы заказов покупателя" page={orders.page} pages={orders.pages} limit={orders.limit} />
            </div>
          </Card>
        </div>

        {(canUpdate || canBlock) && <div className="min-w-0 space-y-6">
          {canUpdate && <Card title="Редактирование">
            <form key={contactKey(draftBase)} {...changes.bindings} className="space-y-3" onSubmit={changes.submit(handleUpdate)}>
              <Input defaultValue={draftBase.name} label="Имя" name="name" required />
              <Input defaultValue={draftBase.phone} label="Телефон" name="phone" required />
              <Input defaultValue={draftBase.email ?? ""} label="Электронная почта" name="email" />
              <label className="block">
                <span className="mb-2 block text-sm font-bold">Активность</span>
                <select
                  className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
                  defaultValue={String(draftBase.is_active)}
                  name="is_active"
                >
                  <option value="true">Активен</option>
                  <option value="false">Неактивен</option>
                </select>
              </label>
              {stale && (
                <div className="space-y-2">
                  <Alert tone="error">Данные покупателя изменились. Проверьте новые контакты перед сохранением.</Alert>
                  <button type="button" className="text-accent-primary min-h-11 text-sm font-bold"
                    onClick={async () => {
                      if (await confirmAction("Загрузить новые данные?\nНесохранённые правки будут потеряны.", { accept: "Загрузить" })) {
                        setDraftBase(user);
                        setFeedbackAction(null);
                      }
                    }}>Загрузить новые данные</button>
                </div>
              )}
              {!stale && feedbackAction === "update" ? feedback : null}
              <SubmitButton disabled={!changes.changed || stale} busy={pendingAction !== null} icon={<Save size={16} />}>
                Сохранить
              </SubmitButton>
            </form>
          </Card>}

          {canBlock && <Card title="Блокировка">
            <div className="space-y-3">
              <p className="text-text-secondary text-sm">
                {user.is_blocked ? "Аккаунт заблокирован. Покупатель не может войти." : "При блокировке покупатель выйдет из аккаунта на всех устройствах."}
              </p>
              {feedbackAction === "block" || feedbackAction === "unblock" ? feedback : null}
              {user.is_blocked ? (
                <button
                  className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition aria-disabled:opacity-60"
                  aria-disabled={pendingAction !== null}
                  aria-busy={pendingAction !== null}
                  onClick={() => void changeAccess(false)}
                  type="button"
                >
                  <Unlock size={16} />
                  Разблокировать
                </button>
              ) : (
                <form className="space-y-3" onSubmit={handleBlock}>
                  <Textarea label="Причина блокировки" name="reason" maxLength={500} />
                  <SubmitButton
                    busy={pendingAction !== null}
                    icon={<Lock size={16} />}
                    tone="danger"
                  >
                    Заблокировать
                  </SubmitButton>
                </form>
              )}
            </div>
          </Card>}
        </div>}
      </section>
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

const ContactRow = ({ value, phone = false }: { value: string; phone?: boolean }) => {
  const [feedback, setFeedback] = useState("");
  const label = phone ? "Телефон" : "Электронная почта";
  const Icon = phone ? Phone : Mail;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback(phone ? "Телефон скопирован" : "Почта скопирована");
    } catch {
      setFeedback("Не удалось скопировать. Выделите текст вручную.");
    }
  };
  return (
    <div className="flex items-center gap-2 py-2 first:pt-0 last:pb-0 sm:gap-3">
      <Icon size={18} className="text-accent-primary shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-text-secondary text-xs">{label}</p>
        <a className="text-text-primary hover:text-accent-primary select-text text-sm font-bold [overflow-wrap:anywhere]"
          href={phone ? `tel:${normalizePhoneNumber(value)}` : `mailto:${value}`}>
          {phone ? formatPhoneMask(value) : value}
        </a>
        {feedback && <p role="status" className="text-text-secondary text-xs">{feedback}</p>}
      </div>
      <button type="button" onClick={copy} aria-label={phone ? "Скопировать телефон" : "Скопировать почту"}
        className="text-accent-primary bg-bg-secondary grid size-11 shrink-0 place-items-center rounded-full">
        <Copy size={18} aria-hidden />
      </button>
    </div>
  );
};

const AddressCard = ({ address }: { address: AdminUserAddressResponse }) => {
  return (
    <article className="border-border min-w-0 rounded-lg border p-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-text-primary font-bold">{address.title ?? `Адрес ${address.id}`}</p>
        {address.is_default ? (
          <span className="bg-bg-secondary border-border rounded-lg border px-2 py-1 text-xs font-bold">
            По умолчанию
          </span>
        ) : null}
      </div>
      <p className="text-text-secondary mt-3 text-sm">{formatAddress(address)}</p>
      {address.comment ? <p className="text-text-muted mt-2 text-xs">{address.comment}</p> : null}
    </article>
  );
};

const OrdersTable = ({ orders, canOpen }: { orders: AdminUserOrderShortResponse[]; canOpen: boolean }) => {
  if (orders.length === 0) {
    return <p className="text-text-secondary">Заказы не найдены.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="admin-records w-full min-w-[720px] border-collapse text-left">
        <thead className="bg-bg-secondary text-text-muted text-xs uppercase">
          <tr>
            <TableHeader>Заказ</TableHeader>
            <TableHeader>Статус</TableHeader>
            <TableHeader>Оплата</TableHeader>
            <TableHeader>Получение</TableHeader>
            <TableHeader>Сумма</TableHeader>
            <TableHeader>Дата</TableHeader>
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr className="border-border border-t align-top" key={order.id}>
              <TableCell label="Заказ">
                {canOpen ? (
                  <Link prefetch={false} className="hover:text-accent-primary font-bold transition" href={ROUTES.ADMIN_ORDER(order.id)}>
                    {order.order_number}
                  </Link>
                ) : <span className="font-bold">{order.order_number}</span>}
                <p className="text-text-muted mt-1 text-xs">{order.items_count ?? 0} поз.</p>
              </TableCell>
              <TableCell label="Статус"><OrderStatusBadge status={order.status} /></TableCell>
              <TableCell label="Оплата"><PaymentStatusBadge orderStatus={order.status} status={order.payment_status} /></TableCell>
              <TableCell label="Получение">{formatDeliveryType(order.delivery_type)}</TableCell>
              <TableCell label="Сумма">{toPriceFormat(order.final_price)}</TableCell>
              <TableCell label="Дата">{formatDate(order.created_at)}</TableCell>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const Input = ({
  defaultValue,
  label,
  name,
  required = false,
}: {
  defaultValue?: string;
  label: string;
  name: string;
  required?: boolean;
}) => {
  const isPhone = name === "phone";
  const [val, setVal] = useState(defaultValue ?? "");

  return (
    <label className="block">
      <span className="mb-2 block text-sm font-bold">{label}</span>
      {isPhone ? (
        <PhoneInput name={name} defaultValue={defaultValue ?? ""} required={required} />
      ) : (
        <input
          className="border-border focus:border-accent-primary placeholder:text-text-muted h-11 w-full rounded-lg border bg-transparent px-3 text-sm transition outline-none"
          name={name}
          minLength={name === "name" ? 2 : undefined}
          maxLength={name === "name" ? 100 : undefined}
          required={required}
          type={name === "email" ? "email" : "text"}
          value={val}
          onChange={(e) => setVal(e.target.value)}
        />
      )}
    </label>
  );
};

const Textarea = ({ label, name, maxLength }: { label: string; name: string; maxLength?: number }) => {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-bold">{label}</span>
      <textarea
        className="border-border focus:border-accent-primary placeholder:text-text-muted min-h-24 w-full resize-y rounded-lg border bg-transparent px-3 py-2 text-sm transition outline-none"
        name={name}
        maxLength={maxLength}
      />
    </label>
  );
};

const SubmitButton = ({
  children,
  disabled = false,
  busy,
  icon,
  tone = "primary",
}: {
  children: ReactNode;
  disabled?: boolean;
  busy: boolean;
  icon: ReactNode;
  tone?: "danger" | "primary";
}) => {
  const className =
    tone === "danger"
      ? "bg-error text-white hover:opacity-90"
      : "bg-accent-primary text-accent-contrast hover:bg-accent-hover";

  return (
    <ReadySubmit check={form => !form.elements.namedItem("phone") || isValidPhone(String(new FormData(form).get("phone") ?? ""))}
      className={`${className} inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition aria-disabled:opacity-60`}
      disabled={disabled}
      aria-disabled={disabled || busy}
      aria-busy={busy}
      type="submit"
    >
      {icon}
      {children}
    </ReadySubmit>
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

const Alert = ({ children, tone }: { children: ReactNode; tone: "error" | "success" }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const alert = ref.current;
    const card = alert?.closest("details, section");
    if (!alert || !card?.contains(document.activeElement)) return;
    const cardBounds = card.getBoundingClientRect();
    if (cardBounds.bottom <= 0 || cardBounds.top >= window.innerHeight) return;
    const bounds = alert.getBoundingClientRect();
    if (bounds.top < 80) alert.scrollIntoView({ block: "nearest", behavior: "instant" });
    else if (bounds.bottom > window.innerHeight) {
      const submit = alert.nextElementSibling;
      (submit instanceof HTMLButtonElement ? submit : alert).scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [children]);

  return (
    <div
      ref={ref}
      role={tone === "error" ? "alert" : "status"}
      aria-atomic="true"
      className={
        tone === "error"
          ? "border-error text-error scroll-mt-20 rounded-lg border bg-red-50 p-4 text-sm font-bold"
          : "text-success scroll-mt-20 rounded-lg border border-green-200 bg-green-50 p-4 text-sm font-bold"
      }
    >
      {children}
    </div>
  );
};

const TableHeader = ({ children }: { children: ReactNode }) => {
  return <th className="px-4 py-3 font-bold">{children}</th>;
};

const TableCell = ({ children, label }: { children: ReactNode; label: string }) => {
  return <td className="px-4 py-4 text-sm" data-label={label}><div>{children}</div></td>;
};

const getNullableFormValue = (formData: FormData, name: string): string | null => {
  const value = formData.get(name);

  if (typeof value !== "string") {
    return null;
  }

  const trimmedValue = value.trim();

  return trimmedValue ? trimmedValue : null;
};

const getRequiredFormValue = (formData: FormData, name: string): string => {
  return getNullableFormValue(formData, name) ?? "";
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

const formatAddress = (address: AdminUserAddressResponse): string => {
  return [
    address.city,
    address.street,
    address.house,
    address.building ? `к. ${address.building}` : null,
    address.apartment ? `кв. ${address.apartment}` : null,
    address.entrance ? `подъезд ${address.entrance}` : null,
    address.floor ? `этаж ${address.floor}` : null,
    address.intercom ? `домофон ${address.intercom}` : null,
  ]
    .filter(Boolean)
    .join(", ");
};
