"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { PushPanel } from "./PushPanel";
import { useFormChanges } from "@/shared/lib/useFormChanges";
import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { confirmAction } from "@/shared/ui/action-dialog";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Mail, Save, Send, Volume2 } from "lucide-react";
import {
  adminNotificationApi,
  type AdminNotificationSettingsResponse,
} from "@/entities/admin-notification";
import { AdminApiError, getAdminErrorMessage } from "@/shared/api";
import {
  ADMIN_ORDER_SOUND_SETTINGS_CHANGED_EVENT,
  enableAdminOrderSound,
  playAdminOrderSound,
} from "@/shared/lib/admin-order-sound";

interface AdminNotificationSettingsViewProps {
  canTest: boolean;
  settings: AdminNotificationSettingsResponse;
}

export const AdminNotificationSettingsView = ({
  settings: initialSettings,
  canTest,
}: AdminNotificationSettingsViewProps) => {
  const [settings, setSettings] = useState(initialSettings);
  const changes = useFormChanges(settings);
  const [soundVolume, setSoundVolume] = useState(initialSettings.admin_order_sound_volume);
  const [soundError, setSoundError] = useState<string | null>(null);
  const previewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(previewTimer.current), []);
  const [error, setError] = useState<string | null>(null);
  const savePending = useRef(false);
  const [isSaving, setIsSaving] = useState(false);

  const [incoming, setIncoming] = useState<AdminNotificationSettingsResponse | null>(null);
  const request = useRef(0);
  const hasUpdate = incoming !== null && incoming.updated_at !== settings.updated_at;

  const readLatest = async () => {
    const id = ++request.current;
    try {
      const response = await adminNotificationApi.getSettings();
      if (id === request.current) setIncoming(response);
    } catch {
      // Saving also checks the version if the live refresh failed.
    }
  };
  useLiveReload("staff-settings", () => { void readLatest(); });

  const applySettings = useCallback((next: AdminNotificationSettingsResponse) => {
    clearTimeout(previewTimer.current);
    setSettings(next);
    setIncoming(null);
    setSoundVolume(next.admin_order_sound_volume);
    setSoundError(null);
    setError(null);
    window.dispatchEvent(
      new CustomEvent(ADMIN_ORDER_SOUND_SETTINGS_CHANGED_EVENT, {
        detail: { enabled: next.admin_order_sound_enabled, volume: next.admin_order_sound_volume },
      }),
    );
  }, []);

  useEffect(() => {
    if (incoming && hasUpdate && !changes.changed && !isSaving) applySettings(incoming);
  }, [incoming, hasUpdate, changes.changed, isSaving, applySettings]);

  const acceptUpdate = async () => {
    if (incoming && await confirmAction("Загрузить настройки уведомлений?\nНесохранённые правки каналов, звука и событий будут потеряны.", {
      accept: "Загрузить", cancel: "К правкам",
    })) applySettings(incoming);
  };

  const handleSettingsSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savePending.current || hasUpdate) return;
    savePending.current = true;
    const formData = new FormData(event.currentTarget);
    setIsSaving(true);
    setError(null);

    return adminNotificationApi
      .updateSettings({
        expected_updated_at: settings.updated_at,
        email_enabled: getBooleanFormValue(formData, "email_enabled"),
        email_from: getNullableFormValue(formData, "email_from"),
        email_sender_name: getRequiredFormValue(formData, "email_sender_name"),
        admin_order_sound_enabled: getBooleanFormValue(formData, "admin_order_sound_enabled"),
        admin_order_sound_volume: getNumberFormValue(formData, "admin_order_sound_volume"),
        notify_admin_1c_error: getBooleanFormValue(formData, "notify_admin_1c_error"),
        notify_admin_new_order: getBooleanFormValue(formData, "notify_admin_new_order"),
        notify_admin_payment_error: getBooleanFormValue(formData, "notify_admin_payment_error"),
        notify_customer_delivery: getBooleanFormValue(formData, "notify_customer_delivery"),
        notify_customer_order_created: getBooleanFormValue(
          formData,
          "notify_customer_order_created",
        ),
        notify_customer_order_status: getBooleanFormValue(formData, "notify_customer_order_status"),
        notify_customer_payment: getBooleanFormValue(formData, "notify_customer_payment"),
        telegram_admin_chat_id: getNullableFormValue(formData, "telegram_admin_chat_id"),
        telegram_enabled: getBooleanFormValue(formData, "telegram_enabled"),
      })
      .then((response) => {
        request.current++;
        applySettings(response);
        return true;
      })
      .catch((err: unknown) => {
        if (err instanceof AdminApiError && err.status === 409) void readLatest();
        setError(getAdminErrorMessage(err, "Не удалось сохранить настройки. Проверьте данные или войдите заново."));
      })
      .finally(() => {
        savePending.current = false;
        setIsSaving(false);
      });
  };

  return (
    <div className="space-y-6">
      <section className="shift-list-head flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Настройки уведомлений</h1>
        <a
          className="bg-accent-primary hover:bg-accent-hover text-accent-contrast inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-bold"
          href="#campaign"
        >
          <Send size={17} aria-hidden /> Новая рассылка
        </a>
      </section>

      <section className="shift-facts grid grid-cols-2 gap-2 md:gap-4 xl:grid-cols-4">
        <SummaryCard label="Электронная почта" value={settings.email_enabled ? "Включена" : "Отключена"} />
        <SummaryCard label="Отправитель" value={settings.email_from ?? "Не указан"} />
        <SummaryCard label="Telegram" value={settings.telegram_enabled ? "Включен" : "Отключен"} />
        <SummaryCard label="ID получателя в Telegram" value={settings.telegram_admin_chat_id ?? "Не указан"} />
      </section>

      <form {...changes.bindings}
        key={settings.updated_at}
        inert={isSaving}
        className="border-border bg-bg-primary shadow-soft rounded-lg border p-5"
        onChange={() => {
          changes.bindings.onChange();
          setError(null);
        }}
        onSubmit={changes.submit(handleSettingsSubmit)}
      >
        <div className="mb-5 flex items-center gap-3">
          <span className="bg-bg-secondary text-accent-primary grid size-10 place-items-center rounded-lg">
            <Mail size={18} />
          </span>
          <div>
            <h2 className="text-text-primary text-lg font-bold">Каналы</h2>
            <p className="text-text-secondary text-sm">Почта и Telegram для системных событий.</p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <SelectBoolean
            defaultValue={settings.email_enabled}
            label="Уведомления по почте"
            name="email_enabled"
          />
          <Input
            defaultValue={settings.email_from ?? undefined}
            label="Почта отправителя"
            name="email_from"
            type="email"
          />
          <Input
            defaultValue={settings.email_sender_name}
            label="Имя отправителя"
            name="email_sender_name"
            maxLength={255}
            required
          />
          <SelectBoolean
            defaultValue={settings.telegram_enabled}
            label="Telegram"
            name="telegram_enabled"
          />
          <Input
            defaultValue={settings.telegram_admin_chat_id ?? undefined}
            label="ID получателя в Telegram"
            name="telegram_admin_chat_id"
            maxLength={100}
          />
        </div>

        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <SettingsGroup title="Администратор">
            <SelectBoolean
              defaultValue={settings.notify_admin_new_order}
              label="Новые заказы"
              name="notify_admin_new_order"
            />
            <SelectBoolean
              defaultValue={settings.admin_order_sound_enabled}
              label="Звуковой сигнал о новом заказе"
              name="admin_order_sound_enabled"
            />
            <label className="block">
              <span className="mb-2 flex items-center justify-between gap-2 text-sm font-bold">
                <span className="inline-flex items-center gap-1.5"><Volume2 size={15} /> Громкость сигнала</span>
                <span className="text-text-secondary">{Math.round(soundVolume * 100)}%</span>
              </span>
              <input
                className="accent-accent-primary h-11 w-full cursor-pointer"
                max="1"
                min="0"
                name="admin_order_sound_volume"
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setSoundVolume(value);
                  setSoundError(null);
                  clearTimeout(previewTimer.current);
                  if (!value) return;
                  void enableAdminOrderSound();
                  previewTimer.current = setTimeout(async () => {
                    if (!await playAdminOrderSound(value)) setSoundError("Проверьте громкость и разрешения браузера.");
                  }, 150);
                }}
                step="0.05"
                type="range"
                value={soundVolume}
              />
              <span className="text-text-secondary mt-1 block text-xs">
                При изменении громкости прозвучит сигнал нового заказа.
              </span>
            </label>

            {soundError && <p role="alert" className="text-sm text-red-700">{soundError}</p>}
            <SelectBoolean
              defaultValue={settings.notify_admin_payment_error}
              label="Ошибки оплаты"
              name="notify_admin_payment_error"
            />
            <SelectBoolean
              defaultValue={settings.notify_admin_1c_error}
              label="Ошибки 1С"
              name="notify_admin_1c_error"
            />
          </SettingsGroup>

          <SettingsGroup title="Клиент">
            <SelectBoolean
              defaultValue={settings.notify_customer_order_created}
              label="Создание заказа"
              name="notify_customer_order_created"
            />
            <SelectBoolean
              defaultValue={settings.notify_customer_order_status}
              label="Статус заказа"
              name="notify_customer_order_status"
            />
            <SelectBoolean
              defaultValue={settings.notify_customer_payment}
              label="Оплата"
              name="notify_customer_payment"
            />
            <SelectBoolean
              defaultValue={settings.notify_customer_delivery}
              label="Доставка"
              name="notify_customer_delivery"
            />
          </SettingsGroup>
        </div>

        {error && !hasUpdate ? <Alert>{error}</Alert> : null}
        <div className="shift-settings-actions" data-conflict={hasUpdate || undefined}>
          {hasUpdate && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
              <span>Настройки уведомлений изменились на другом устройстве. Ваши правки остались в форме.</span>
              <button type="button" className="min-h-11 rounded-xl bg-accent-primary px-4 font-semibold text-accent-contrast"
                onClick={() => void acceptUpdate()}>Загрузить изменения</button>
            </div>
          )}
          <ReadySubmit
            className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 items-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-60"
            disabled={!changes.changed || isSaving || hasUpdate}
            aria-busy={isSaving}
            data-quick-save
            type="submit"
          >
            <Save size={16} />
            Сохранить
          </ReadySubmit>
        </div>
      </form>
      {canTest && (
        <details className="border-border bg-bg-primary shadow-soft rounded-lg border p-4 sm:p-5">
          <summary className="text-text-primary cursor-pointer font-bold">Проверка каналов</summary>
          <p className="text-text-secondary mt-2 text-sm">
            Тест отправит настоящее сообщение указанному получателю. Используются сохранённые настройки.
          </p>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <ChannelTest channel="email" />
            <ChannelTest channel="Telegram" />
          </div>
        </details>
      )}
      <PushPanel />
    </div>
  );
};

function ChannelTest({ channel }: { channel: "email" | "Telegram" }) {
  const email = channel === "email";
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const data = new FormData(event.currentTarget);
    const message = getNullableFormValue(data, "message");
    pending.current = true;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = email
        ? await adminNotificationApi.sendTestEmail({
            email: getRequiredFormValue(data, "email"),
            subject: getNullableFormValue(data, "subject"),
            message,
          })
        : await adminNotificationApi.sendTestTelegram({ chat_id: getRequiredFormValue(data, "chat_id"), message });
      setSuccess(result.message);
    } catch (err) {
      setError(getAdminErrorMessage(err, "Не удалось отправить сообщение. Проверьте настройки канала."));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <article className="border-border bg-bg-secondary min-w-0 rounded-lg border p-4">
      <h3 className="text-text-primary font-bold">Тест {channel}</h3>
      <form
        className="mt-4 space-y-4"
        onSubmit={submit}
        onChange={() => { setError(""); setSuccess(""); }}
      >
        <fieldset className="min-w-0 space-y-4" disabled={busy}>
          {email ? (
            <>
              <Input label="Получатель" name="email" type="email" required />
              <Input label="Тема" name="subject" maxLength={255} />
            </>
          ) : (
            <Input label="Chat ID" name="chat_id" maxLength={100} required />
          )}
          <label className="block text-sm font-bold">
            Сообщение
            <textarea
              className="border-border focus:border-accent-primary bg-bg-primary mt-2 block w-full rounded-lg border p-3 font-normal"
              name="message"
              rows={2}
              maxLength={1000}
              placeholder="По умолчанию отправим проверочное сообщение"
            />
          </label>
        </fieldset>
        {error && <Alert>{error}</Alert>}
        {success && <p role="status" className="text-sm font-semibold break-words text-emerald-800">{success}</p>}
        <ReadySubmit
          className="bg-accent-primary text-accent-contrast hover:bg-accent-hover min-h-11 rounded-lg px-4 py-2 text-sm font-bold aria-disabled:opacity-60"
          type="submit"
          disabled={busy}
          aria-busy={busy}
        >
          Отправить {channel}
        </ReadySubmit>
      </form>
    </article>
  );
}

const SettingsGroup = ({ children, title }: { children: ReactNode; title: string }) => (
  <section className="border-border bg-bg-secondary rounded-lg border p-4">
    <h3 className="text-text-primary font-bold">{title}</h3>
    <div className="mt-4 grid gap-4 sm:grid-cols-2">{children}</div>
  </section>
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
      className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
      defaultValue={String(defaultValue)}
      name={name}
    >
      <option value="true">Включено</option>
      <option value="false">Отключено</option>
    </select>
  </label>
);

const Input = ({
  defaultValue,
  label,
  maxLength,
  name,
  required = false,
  type = "text",
}: {
  defaultValue?: string | undefined;
  label: string;
  maxLength?: number;
  name: string;
  required?: boolean;
  type?: string;
}) => (
  <label className="block">
    <span className="mb-2 block text-sm font-bold">{label}</span>
    <input
      className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
      defaultValue={defaultValue}
      maxLength={maxLength}
      name={name}
      required={required}
      pattern={required ? ".*\\S.*" : undefined}
      title={required ? label : undefined}
      type={type}
    />
  </label>
);

const SummaryCard = ({ label, value }: { label: string; value: string }) => (
  <article className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
    <p className="text-text-secondary text-sm">{label}</p>
    <p className="text-text-primary mt-2 text-xl font-bold break-words">{value}</p>
  </article>
);

const Alert = ({ children }: { children: ReactNode }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "center", behavior: "instant" });
  }, [children]);

  return (
    <div
      ref={ref}
      role="alert"
      aria-atomic="true"
      className="border-border bg-bg-primary text-error mt-5 rounded-lg border p-4 text-sm font-bold"
    >
      {children}
    </div>
  );
};

const getRequiredFormValue = (formData: FormData, name: string): string => {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
};

const getNullableFormValue = (formData: FormData, name: string): string | null => {
  const value = getRequiredFormValue(formData, name);
  return value ? value : null;
};

const getBooleanFormValue = (formData: FormData, name: string): boolean => {
  return formData.get(name) === "true";
};

const getNumberFormValue = (formData: FormData, name: string): number => {
  const value = Number(formData.get(name));
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.5;
};
