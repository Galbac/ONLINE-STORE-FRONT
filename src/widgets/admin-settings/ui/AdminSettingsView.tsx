"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { storefrontOrigin } from "@/shared/config/adminApp";
import { decimalInputProps } from "@/shared/lib/decimal-input";
import { useFormChanges } from "@/shared/lib/useFormChanges";
import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { confirmAction } from "@/shared/ui/action-dialog";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AdminSection } from "@/shared/ui/AdminSection";
import { Clock, Store, Phone, KeyRound, Smartphone, SlidersHorizontal, Save, CreditCard, ShieldCheck, Info } from "lucide-react";

import {
  adminSettingsApi,
  type AdminSettingsPayload,
  type AdminSettingsResponse,
  type DayScheduleItem,
} from "@/entities/admin-settings";
import { AdminApiError, API_ENDPOINTS } from "@/shared/api";
import { ROUTES } from "@/shared/config";
import { CustomerAuthOptions, accessMethodError, readCustomerAuth } from "./CustomerAuthOptions";
import { localizeErrorMessage } from "@/shared/lib/format";
import { notifySettingsUpdated } from "@/entities/settings";
import { AddressInput } from "@/features/address-search";
import { AppUpdates } from "./AppUpdates";
import { MobileHomeEditor, homeChanges } from "./MobileHomeEditor";
import { WeeklyScheduleEditor } from "./WeeklyScheduleEditor";
import { PhoneInput } from "@/shared/ui/phone-input";
import { normalizePhoneNumber } from "@/shared/lib/format/phone";

interface AdminSettingsViewProps {
  settings: AdminSettingsResponse;
}

const sections = [
  ["store", "Магазин", Store],
  ["hours", "График", Clock],
  ["ordering", "Заказы", SlidersHorizontal],
  ["login", "Вход", KeyRound],
  ["phone", "Телефон", Phone],
  ["gateway", "Оплата", CreditCard],
  ["app", "Приложение", Smartphone],
  ["updates", "Обновления", Smartphone],
] as const;

function revealSection(key: string) {
  const section = document.getElementById("settings-" + key);
  if (!(section instanceof HTMLDetailsElement)) return;
  section.open = true;
  section.querySelector("summary")?.focus({ preventScroll: true });
  section.scrollIntoView({ block: "start" });
}

export const AdminSettingsView = ({ settings: initialSettings }: AdminSettingsViewProps) => {
  const [settings, setSettings] = useState(initialSettings);
  const [city, setCity] = useState(initialSettings.default_city ?? "");
  const [siteOrigin, setSiteOrigin] = useState("");
  useEffect(() => setSiteOrigin(storefrontOrigin(window.location.origin)), []);
  const [schedule, setSchedule] = useState<DayScheduleItem[] | null>(initialSettings.schedule ?? null);
  const scheduleChanged = JSON.stringify(schedule) !== JSON.stringify(settings.schedule ?? null);
  const [home, setHome] = useState(initialSettings.mobile_home);
  const homePatch = homeChanges(settings.mobile_home, home);
  const homeChanged = Object.keys(homePatch).length > 0;
  const changes = useFormChanges(settings, scheduleChanged || homeChanged);
  const [workingHours, setWorkingHours] = useState<string>(initialSettings.working_hours ?? "");
  const [paymentProvider, setPaymentProvider] = useState<string>(initialSettings.payment_provider || "yookassa");
  const [robokassaIsTest, setRobokassaIsTest] = useState<boolean>(Boolean(initialSettings.robokassa_is_test));
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<ReturnType<typeof accessMethodError>>(null);
  const [isPending, setIsPending] = useState(false);
  const [revision, setRevision] = useState(0);
  const [incoming, setIncoming] = useState<AdminSettingsResponse | null>(null);
  const request = useRef(0);
  const expanded = useRef<boolean[]>([]);
  const form = changes.bindings.ref;
  const dirty = changes.changed || scheduleChanged || homeChanged;
  const hasUpdate = incoming !== null && incoming.updated_at !== settings.updated_at;

  const readLatest = async () => {
    const id = ++request.current;
    try {
      const data = await adminSettingsApi.get();
      if (id === request.current) setIncoming(data);
    } catch {
      // The next live event or save will recheck the version.
    }
  };
  useLiveReload("settings staff-settings delivery", () => { void readLatest(); });

  const applySettings = useCallback((next: AdminSettingsResponse) => {
    expanded.current = Array.from(form.current?.querySelectorAll("details") ?? [], section => section.open);
    setIncoming(null);
    setSettings(next);
    setHome(next.mobile_home);
    setCity(next.default_city ?? "");
    setPaymentProvider(next.payment_provider || "yookassa");
    setRobokassaIsTest(Boolean(next.robokassa_is_test));
    setSchedule(next.schedule ?? null);
    setWorkingHours(next.working_hours ?? "");
    setAuthError(null);
    setError(null);
    setMessage(null);
    setRevision(value => value + 1);
  }, [form]);

  useLayoutEffect(() => {
    if (!revision) return;
    form.current?.querySelectorAll("details").forEach((section, index) => {
      if (expanded.current[index]) section.open = true;
    });
  }, [form, revision]);

  useEffect(() => {
    if (incoming && hasUpdate && !dirty && !isPending) applySettings(incoming);
  }, [incoming, hasUpdate, dirty, isPending, applySettings]);

  const acceptUpdate = async () => {
    if (!incoming || !await confirmAction("Загрузить новые настройки?\nНесохранённые правки будут потеряны.", { accept: "Загрузить" })) return;
    applySettings(incoming);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isPending || hasUpdate) return;
    const formData = new FormData(event.currentTarget);
    setIsPending(true);
    setMessage(null);
    setError(null);

    const issue = settings.customer_auth ? accessMethodError(formData) : null;
    setAuthError(issue);
    if (issue) {
      setIsPending(false);
      const field = event.currentTarget.querySelector<HTMLInputElement>(`input[name="${issue.field}"]`);
      const group = field?.closest("details");
      if (group) group.open = true;
      field?.focus({ preventScroll: true });
      field?.closest("fieldset")?.scrollIntoView({ block: "center" });
      return;
    }
    const payload = getSettingsPayload(formData, settings, schedule);

    if (homeChanged) payload.mobile_home = homePatch;
    if (Object.keys(payload).length === 0) {
      setIsPending(false);
      setMessage("Нет изменений для сохранения.");
      return Promise.resolve(true);
    }

    if (settings.updated_at) payload.expected_updated_at = settings.updated_at;
    request.current++;
    return adminSettingsApi
      .update(payload)
      .then((response) => {
        request.current++;
        applySettings(response);
        notifySettingsUpdated();
        return true;
      })
      .catch((updateError: unknown) => {
        if (updateError instanceof AdminApiError && updateError.status === 409) void readLatest();
        setError(getSettingsErrorMessage(updateError));
      })
      .finally(() => {
        setIsPending(false);
      });
  };

  return (
    <div className="shift-settings-page">
      <section className="shift-list-head shift-settings-intro">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold sm:text-3xl">Общие настройки</h1>
          <p className="mt-1.5 text-sm font-medium [overflow-wrap:anywhere]">
            {settings.shop_name}{settings.default_city && ` · ${settings.default_city}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          {settings.maintenance_mode && <span>Сайт на паузе</span>}
          {settings.working_hours && <span><Clock size={16} aria-hidden="true" />{settings.working_hours}</span>}
        </div>
      </section>
      <nav className="shift-settings-links" aria-label="Разделы настроек">
        {sections.map(([key, label, Icon]) =>
          (key === "login" && !settings.customer_auth) || (key === "app" && !home) ? null : (
            <button key={key} type="button" aria-controls={"settings-" + key} onClick={() => revealSection(key)}>
              <Icon size={17} aria-hidden="true" />{label}
            </button>
          )
        )}
      </nav>
      <form id="store-info" tabIndex={-1} {...changes.bindings}
        className="shift-settings"
        onChange={(event) => {
          changes.bindings.onChange();
          setError(null);
          setMessage(null);
          if (settings.customer_auth) setAuthError(accessMethodError(new FormData(event.currentTarget)));
        }}
        onSubmit={changes.submit(handleSubmit)}
      >
        <fieldset key={revision} className="min-w-0" disabled={isPending}>
        <AdminSection id="settings-store" title="Магазин и контакты" icon={Store}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Input
            defaultValue={settings.shop_name}
            label="Название магазина"
            name="shop_name"
            required
          />
          <Input name="legal_name" label="ИП или организация" defaultValue={settings.legal_name ?? ""} />
          <Input name="inn" label="ИНН" inputMode="numeric" pattern="[0-9]{10}([0-9]{2})?" maxLength={12} defaultValue={settings.inn ?? ""} />
          <Input name="ogrn" label="ОГРН или ОГРНИП" inputMode="numeric" pattern="[0-9]{13}([0-9]{2})?" maxLength={15} defaultValue={settings.ogrn ?? ""} />
          <Input defaultValue={settings.phone ?? undefined} label="Телефон" name="phone" />
          <Input
            defaultValue={settings.whatsapp_phone ?? undefined}
            label="WhatsApp поддержки"
            name="whatsapp_phone"
            type="tel"
            placeholder="Номер с кодом страны"
          />
          <Input
            defaultValue={settings.email ?? undefined}
            label="Электронная почта"
            name="email"
            type="email"
          />
          <AddressInput
            admin
            required={false}
            value={city}
            label="Город по умолчанию"
            name="default_city"
            onChange={setCity}
            onSelect={item => { setCity(item.city); changes.bindings.onChange(); }}
          />
          <Input
            defaultValue={settings.currency}
            label="Валюта"
            name="currency"
            required
          />
          <Input
            defaultValue={settings.min_order_amount}
            label="Мин. сумма заказа"
            min="0"
            name="min_order_amount"
            required
            step="0.01"
            type="number"
          />
        </div>

        <div className="mt-4">
          <Textarea defaultValue={settings.address ?? undefined} label="Адрес" name="address" />
        </div>

        </AdminSection>
        <AdminSection id="settings-hours" title="График работы" icon={Clock}>
        {/* График работы магазина по дням недели */}
        <div id="store-hours" tabIndex={-1} className="mt-6 scroll-mt-24 border-t border-border pt-5">
          <WeeklyScheduleEditor
            schedule={schedule}
            workingHoursSummary={settings.working_hours}
            onChange={(newSchedule, summaryText) => {
              setSchedule(newSchedule);
              setWorkingHours(summaryText);
            }}
          />
          <input type="hidden" name="working_hours" value={workingHours} />
        </div>

        </AdminSection>
        <AdminSection id="settings-ordering" title="Заказы и способы оплаты" icon={SlidersHorizontal}>
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <SelectBoolean
            defaultValue={settings.delivery_enabled}
            label="Доставка курьером"
            name="delivery_enabled"
          />
          <SelectBoolean
            defaultValue={settings.pickup_enabled}
            label="Самовывоз"
            name="pickup_enabled"
          />
          <SelectBoolean
            defaultValue={settings.online_payment_enabled}
            label="Онлайн-оплата картой"
            name="online_payment_enabled"
          />
          <SelectBoolean
            defaultValue={settings.pay_on_delivery_enabled}
            label="Оплата при получении"
            name="pay_on_delivery_enabled"
          />
          {settings.promo_codes_enabled !== undefined && (
            <SelectBoolean defaultValue={settings.promo_codes_enabled} label="Приём промокодов" name="promo_codes_enabled" />
          )}
          {settings.loyalty_program_enabled !== undefined && (
            <div className="min-w-0">
              <SelectBoolean defaultValue={settings.loyalty_program_enabled} label="Бонусная программа" name="loyalty_program_enabled" />
              <p className="mt-1 text-xs text-slate-500">При отключении начисление и списание приостанавливаются. Баланс и история сохраняются.</p>
            </div>
          )}
          <SelectBoolean
            defaultValue={settings.maintenance_mode}
            label="Режим техобслуживания (сайт на паузе)"
            name="maintenance_mode"
          />
        </div>

        </AdminSection>
        {settings.customer_auth && (
          <AdminSection id="settings-login" title="Вход и регистрация" icon={KeyRound}>
            <CustomerAuthOptions value={settings.customer_auth} error={authError} />
          </AdminSection>
        )}
        <AdminSection id="settings-phone" title="Подтверждение телефона" icon={Phone}>
          <fieldset id="store-phone" tabIndex={-1} className="scroll-mt-24 rounded-xl border border-slate-200 p-4 md:col-span-2 xl:col-span-3">
            <legend className="px-1 text-sm font-bold">Подтверждение телефона в профиле и при оформлении заказа</legend>
            <p className="mb-3 text-xs text-slate-500">
              Выберите один способ. Для отправки СМС нужно согласовать имя отправителя в SMS.ru.
            </p>
            <div className="flex flex-wrap gap-x-6 gap-y-3">
              {(["sms", "call"] as const).map((method) => (
                <label key={method} className="flex items-center gap-2 text-sm font-medium">
                  <input
                    type="radio"
                    name="phone_verification_method"
                    value={method}
                    defaultChecked={(settings.phone_verification_method ?? "sms") === method}
                    className="size-4 accent-emerald-700"
                  />
                  {method === "call" ? "Звонок покупателя на номер SMS.ru" : "Код из СМС"}
                </label>
              ))}
            </div>
          </fieldset>
        </AdminSection>
        <AdminSection id="settings-gateway" title="Платёжный шлюз" icon={CreditCard}>
        {/* Платёжный шлюз (Онлайн-оплата) */}
        <div id="store-payments" tabIndex={-1} className="mt-6 scroll-mt-24 border-t border-border pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-bold text-text-primary flex items-center gap-2">
                <CreditCard size={18} className="text-accent-primary" />
                Приём онлайн-платежей
              </h3>
              <p className="text-xs text-text-secondary mt-0.5">
                Выберите активный сервис эквайринга и настройте ключи интеграции
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-accent-primary/10 text-accent-primary border border-accent-primary/20">
              <ShieldCheck size={13} />
              Сохранено в настройках — {settings.payment_provider === "tbank" ? "Т-Банк" : settings.payment_provider === "robokassa" ? "Robokassa" : "ЮKassa"}
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="block">
                <span className="mb-2 block text-sm font-bold">Основной платёжный сервис</span>
                <select
                  className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm font-medium transition outline-none"
                  name="payment_provider"
                  value={paymentProvider}
                  onChange={(e) => setPaymentProvider(e.target.value)}
                >
                  <option value="yookassa">ЮKassa (YooKassa)</option>
                  <option value="robokassa">Робокасса (Robokassa)</option>
                  <option value="tbank">Т-Банк</option>
                </select>
              </label>
              <p className="mt-1 text-xs text-text-secondary">
                Переключает шлюз, на который перенаправляется покупатель при онлайн-оплате.
              </p>
            </div>

            {paymentProvider === "robokassa" && (
              <div>
                <label className="block">
                  <span className="mb-2 block text-sm font-bold">Режим Robokassa</span>
                  <select
                    className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm font-medium transition outline-none"
                    name="robokassa_is_test"
                    disabled={settings.robokassa_test_forced}
                    value={settings.robokassa_test_forced || robokassaIsTest ? "true" : "false"}
                    onChange={(e) => setRobokassaIsTest(e.target.value === "true")}
                  >
                    <option value="false">Боевой режим</option>
                    <option value="true">Тестовый режим</option>
                  </select>
                </label>
                <p className="mt-1 text-xs text-text-secondary">
                  {settings.robokassa_test_forced
                    ? "Тестовый режим задан на сервере. Списаний не будет."
                    : robokassaIsTest
                      ? "Для проверки используйте тестовые карты. Списаний не будет."
                      : "В боевом режиме с карты покупателя списываются деньги."}
                </p>
              </div>
            )}
          </div>

          {/* Поля Robokassa */}
          {paymentProvider === "robokassa" ? (
            <div key={paymentProvider} className="mt-4 rounded-xl border border-border bg-bg-secondary/40 p-4 space-y-4">
              <div className="flex items-center gap-2 text-sm font-bold text-text-primary">
                <span>Параметры подключения Robokassa</span>
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                <Input
                  defaultValue={settings.robokassa_merchant_login ?? undefined}
                  label="Логин магазина"
                  name="robokassa_merchant_login"
                  placeholder="shop_login"
                />
                <PaymentSecret
                  configured={Boolean(settings.robokassa_password_1_configured)}
                  disabled={isPending}
                  label="Пароль №1 (оплата)"
                  name="robokassa_password_1"
                />
                <PaymentSecret
                  configured={Boolean(settings.robokassa_password_2_configured)}
                  disabled={isPending}
                  label="Пароль №2 (ResultURL)"
                  name="robokassa_password_2"
                />
              </div>

              <div className="rounded-lg bg-bg-primary p-3 border border-border/80 text-xs text-text-secondary space-y-1.5">
                <div className="font-semibold text-text-primary flex items-center gap-1.5">
                  <Info size={14} className="text-accent-primary" />
                  Реквизиты для личного кабинета Robokassa:
                </div>
                <p>• <b>Result URL:</b> <code className="bg-bg-secondary px-1 py-0.5 rounded text-[11px] [overflow-wrap:anywhere]">{siteOrigin}{API_ENDPOINTS.PAYMENT.WEBHOOK}</code> (Метод: POST)</p>
                <p>• <b>Success URL:</b> <code className="bg-bg-secondary px-1 py-0.5 rounded text-[11px] [overflow-wrap:anywhere]">{siteOrigin}{ROUTES.PAYMENT_SUCCESS}</code> (Метод: GET/POST)</p>
                <p>• <b>Fail URL:</b> <code className="bg-bg-secondary px-1 py-0.5 rounded text-[11px] [overflow-wrap:anywhere]">{siteOrigin}{ROUTES.PAYMENT_FAIL}</code> (Метод: GET/POST)</p>
              </div>
            </div>
          ) : paymentProvider === "tbank" ? (
            <div className="mt-4 space-y-2 rounded-xl border border-border bg-bg-secondary/40 p-4 text-sm">
              <p className="font-bold">Т-Банк · {!settings.tbank_configured ? "Терминал не настроен" :
                settings.tbank_mode === "live" ? "Рабочий терминал" : "Тестовый режим"}</p>
              <p>{settings.tbank_configured
                ? settings.tbank_capture_mode === "manual" ? "По карте сумма резервируется до сборки. После взвешивания спишется итог заказа." : "Сумма списывается сразу при оплате."
                : "Перед включением укажите режим и реквизиты терминала на сервере."}</p>
              <p className="text-text-secondary">Покупатель выбирает способ оплаты на странице банка.</p>
              <code className="block text-xs [overflow-wrap:anywhere]">{siteOrigin}{API_ENDPOINTS.PAYMENT.WEBHOOK}</code>
            </div>
          ) : (
            /* Поля ЮKassa */
            <div key={paymentProvider} className="mt-4 rounded-xl border border-border bg-bg-secondary/40 p-4 space-y-4">
              <div className="flex items-center gap-2 text-sm font-bold text-text-primary">
                <span>Параметры подключения ЮKassa</span>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <Input
                  defaultValue={settings.yookassa_shop_id ?? undefined}
                  label="Номер магазина (Shop ID)"
                  name="yookassa_shop_id"
                  placeholder="123456"
                />
                <PaymentSecret
                  configured={Boolean(settings.yookassa_secret_key_configured)}
                  disabled={isPending}
                  label="Секретный ключ (Secret Key)"
                  name="yookassa_secret_key"
                />
              </div>

              <div className="rounded-lg bg-bg-primary p-3 border border-border/80 text-xs text-text-secondary space-y-1.5">
                <div className="font-semibold text-text-primary flex items-center gap-1.5">
                  <Info size={14} className="text-accent-primary" />
                  Настройка Webhook в личном кабинете ЮKassa:
                </div>
                <p>• <b>URL для уведомлений:</b> <code className="bg-bg-secondary px-1 py-0.5 rounded text-[11px] [overflow-wrap:anywhere]">{siteOrigin}{API_ENDPOINTS.PAYMENT.WEBHOOK}</code></p>
                <p>• <b>События:</b> payment.succeeded, payment.canceled, refund.succeeded</p>
              </div>
            </div>
          )}
        </div>

        </AdminSection>
        {home && (
          <AdminSection id="settings-app" title="Мобильное приложение" icon={Smartphone}>
            <MobileHomeEditor siteOrigin={siteOrigin} value={home} onChange={setHome} disabled={isPending} />
          </AdminSection>
        )}
        </fieldset>
        <div className="shift-settings-actions" data-conflict={hasUpdate || undefined}>
        {hasUpdate ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
            <span>Настройки изменились на другом устройстве. Ваши правки остались в форме.</span>
            <button type="button" onClick={() => void acceptUpdate()}
              className="min-h-11 rounded-xl bg-accent-primary px-4 font-semibold text-white">Загрузить изменения</button>
          </div>
        ) : message || error ? (
          <div className="min-w-0 flex-1">
            <Alert tone={error ? "error" : "success"}>{error || message}</Alert>
          </div>
        ) : null}
        <ReadySubmit check={form => !settings.customer_auth || !accessMethodError(new FormData(form))}
          data-quick-save
          id="store-save"
          className="bg-accent-primary text-accent-contrast hover:bg-accent-hover scroll-mt-24 max-sm:w-full max-sm:justify-center inline-flex h-11 items-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:opacity-60"
          disabled={isPending || hasUpdate || !dirty}
          type="submit"
        >
          <Save size={16} />
          {isPending ? "Сохранение…" : "Сохранить"}
        </ReadySubmit>
        </div>
      </form>
      <AppUpdates />
    </div>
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
      className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
      defaultValue={String(defaultValue)}
      name={name}
    >
      <option value="true">Включено</option>
      <option value="false">Отключено</option>
    </select>
  </label>
);

const PaymentSecret = ({ configured, disabled, label, name }: {
  configured: boolean;
  disabled: boolean;
  label: string;
  name: string;
}) => {
  const [remove, setRemove] = useState(false);
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-2">
      <div>
        <Input
          label={label}
          name={name}
          type="password"
          disabled={remove}
          placeholder={configured ? "Значение сохранено" : "Введите значение"}
        />
      </div>
      {configured && (
        <label className="flex min-h-9 items-center gap-2 text-xs font-medium text-text-secondary">
          <input
            type="checkbox"
            className="size-4 shrink-0 accent-emerald-700"
            name={"clear_" + name}
            aria-label={"Удалить сохранённое значение поля «" + label + "»"}
            checked={remove}
            onChange={(event) => setRemove(event.target.checked)}
          />
          Удалить сохранённое значение
        </label>
      )}
    </fieldset>
  );
};

const Input = ({
  defaultValue,
  disabled = false,
  label,
  min,
  name,
  placeholder,
  required = false,
  step,
  type = "text", inputMode, pattern, maxLength,
}: {
  inputMode?: "numeric"; pattern?: string; maxLength?: number;
  defaultValue?: string | undefined;
  disabled?: boolean;
  label: string;
  min?: string | undefined;
  name: string;
  placeholder?: string | undefined;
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
        <PhoneInput name={name} defaultValue={defaultValue ?? ""} required={required} disabled={disabled} />
      ) : (
        <input
          className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
          name={name}
          required={required}
          min={min}
          {...(step === "0.01" ? decimalInputProps() : { step, type, inputMode, pattern })}
          placeholder={placeholder}
          disabled={disabled}
          max={name === "min_order_amount" ? "9999999999.99" : undefined}
          maxLength={type === "password" ? 255 : maxLength}
          autoComplete={type === "password" ? "new-password" : undefined}
          value={val}
          onChange={(e) => setVal(inputMode === "numeric" ? e.target.value.replace(/\D/g, "") : e.target.value)}
        />
      )}
    </label>
  );
};

const Textarea = ({
  defaultValue,
  label,
  name,
}: {
  defaultValue?: string | undefined;
  label: string;
  name: string;
}) => (
  <label className="block">
    <span className="mb-2 block text-sm font-bold">{label}</span>
    <textarea
      className="border-border focus:border-accent-primary bg-bg-primary min-h-28 w-full resize-y rounded-lg border px-3 py-3 text-sm transition outline-none"
      defaultValue={defaultValue}
      name={name}
    />
  </label>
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

const getSettingsPayload = (
  formData: FormData,
  currentSettings: AdminSettingsResponse,
  schedule: DayScheduleItem[] | null,
): AdminSettingsPayload => {
  const nextSettings = {
    address: getNullableFormValue(formData, "address"),
    currency: getRequiredFormValue(formData, "currency"),
    default_city: getNullableFormValue(formData, "default_city"),
    delivery_enabled: getBooleanFormValue(formData, "delivery_enabled"),
    email: getNullableFormValue(formData, "email"),
    maintenance_mode: getBooleanFormValue(formData, "maintenance_mode"),
    min_order_amount: getRequiredFormValue(formData, "min_order_amount"),
    online_payment_enabled: getBooleanFormValue(formData, "online_payment_enabled"),
    pay_on_delivery_enabled: getBooleanFormValue(formData, "pay_on_delivery_enabled"),
    phone: formData.get("phone") ? normalizePhoneNumber(getRequiredFormValue(formData, "phone")) || null : null,
    whatsapp_phone: normalizePhoneNumber(getNullableFormValue(formData, "whatsapp_phone")) || null,
    pickup_enabled: getBooleanFormValue(formData, "pickup_enabled"),
    shop_name: getRequiredFormValue(formData, "shop_name"),
    working_hours: getNullableFormValue(formData, "working_hours"),
    payment_provider: getRequiredFormValue(formData, "payment_provider"),
    robokassa_merchant_login: getNullableFormValue(formData, "robokassa_merchant_login"),
    robokassa_is_test: getBooleanFormValue(formData, "robokassa_is_test"),
    yookassa_shop_id: getNullableFormValue(formData, "yookassa_shop_id"),
  };
  const payload: AdminSettingsPayload = {};
  if (formData.has("promo_codes_enabled") && currentSettings.promo_codes_enabled !== undefined) {
    addChangedField(payload, "promo_codes_enabled", getBooleanFormValue(formData, "promo_codes_enabled"), currentSettings.promo_codes_enabled);
  }
  if (formData.has("loyalty_program_enabled") && currentSettings.loyalty_program_enabled !== undefined) {
    addChangedField(payload, "loyalty_program_enabled", getBooleanFormValue(formData, "loyalty_program_enabled"), currentSettings.loyalty_program_enabled);
  }
  if (currentSettings.customer_auth) {
    const auth = readCustomerAuth(formData, currentSettings.customer_auth);
    if (auth) payload.customer_auth = auth;
  }

  for (const key of ["legal_name", "inn", "ogrn", "phone_verification_method"] as const) {
    addChangedField(payload, key, getNullableFormValue(formData, key), currentSettings[key] ?? null);
  }
  addChangedField(payload, "address", nextSettings.address, currentSettings.address ?? null);
  addChangedField(payload, "currency", nextSettings.currency, currentSettings.currency);
  addChangedField(
    payload,
    "default_city",
    nextSettings.default_city,
    currentSettings.default_city ?? null,
  );
  addChangedField(
    payload,
    "delivery_enabled",
    nextSettings.delivery_enabled,
    currentSettings.delivery_enabled,
  );
  addChangedField(payload, "email", nextSettings.email, currentSettings.email ?? null);
  addChangedField(
    payload,
    "maintenance_mode",
    nextSettings.maintenance_mode,
    currentSettings.maintenance_mode,
  );
  addChangedField(
    payload,
    "min_order_amount",
    nextSettings.min_order_amount,
    currentSettings.min_order_amount,
  );
  addChangedField(
    payload,
    "online_payment_enabled",
    nextSettings.online_payment_enabled,
    currentSettings.online_payment_enabled,
  );
  addChangedField(
    payload,
    "pay_on_delivery_enabled",
    nextSettings.pay_on_delivery_enabled,
    currentSettings.pay_on_delivery_enabled,
  );
  addChangedField(payload, "phone", nextSettings.phone, normalizePhoneNumber(currentSettings.phone ?? "") || null);
  addChangedField(payload, "whatsapp_phone", nextSettings.whatsapp_phone, normalizePhoneNumber(currentSettings.whatsapp_phone ?? "") || null);
  addChangedField(
    payload,
    "pickup_enabled",
    nextSettings.pickup_enabled,
    currentSettings.pickup_enabled,
  );
  addChangedField(payload, "shop_name", nextSettings.shop_name, currentSettings.shop_name);
  addChangedField(
    payload,
    "working_hours",
    nextSettings.working_hours,
    currentSettings.working_hours ?? null,
  );
  addChangedField(payload, "payment_provider", nextSettings.payment_provider, currentSettings.payment_provider ?? "yookassa");
  if (formData.has("robokassa_merchant_login")) addChangedField(payload, "robokassa_merchant_login", nextSettings.robokassa_merchant_login, currentSettings.robokassa_merchant_login ?? null);
  if (formData.has("robokassa_is_test")) addChangedField(payload, "robokassa_is_test", nextSettings.robokassa_is_test, Boolean(currentSettings.robokassa_is_test));
  if (formData.has("yookassa_shop_id")) addChangedField(payload, "yookassa_shop_id", nextSettings.yookassa_shop_id, currentSettings.yookassa_shop_id ?? null);

  for (const field of ["robokassa_password_1", "robokassa_password_2", "yookassa_secret_key"]) {
    const value = getNullableFormValue(formData, field);
    if (formData.has("clear_" + field)) payload[field] = null;
    else if (value) payload[field] = value;
  }

  if (schedule && JSON.stringify(schedule) !== JSON.stringify(currentSettings.schedule ?? null)) {
    payload.schedule = schedule;
  }

  return payload;
};

const addChangedField = (
  payload: AdminSettingsPayload,
  field: string,
  nextValue: boolean | string | null,
  currentValue: boolean | string | null,
): void => {
  if (nextValue !== currentValue) {
    payload[field] = nextValue;
  }
};

const getSettingsErrorMessage = (error: unknown): string => {
  if (error instanceof AdminApiError && error.detail) {
    return localizeErrorMessage(error.detail);
  }

  return "Не удалось сохранить настройки. Проверьте данные или войдите заново.";
};
