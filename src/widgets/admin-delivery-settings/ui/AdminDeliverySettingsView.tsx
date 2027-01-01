"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { decimalInputProps } from "@/shared/lib/decimal-input";
import { AddressInput } from "@/features/address-search";
import { useFormChanges } from "@/shared/lib/useFormChanges";
import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Save } from "lucide-react";
import { adminDeliveryApi, type AdminDeliverySettingsResponse } from "@/entities/admin-delivery";
import { ROUTES } from "@/shared/config";
import { getAdminErrorMessage } from "@/shared/api";

interface AdminDeliverySettingsViewProps {
  settings: AdminDeliverySettingsResponse;
}

export const AdminDeliverySettingsView = ({
  settings: initialSettings,
}: AdminDeliverySettingsViewProps) => {
  const [settings, setSettings] = useState(initialSettings);
  const [city, setCity] = useState(initialSettings.default_city ?? "");
  const changes = useFormChanges(settings);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setIsPending(true);
    setError(null);

    return adminDeliveryApi
      .updateSettings({
        base_delivery_price: getRequiredFormValue(formData, "base_delivery_price"),
        default_city: getNullableFormValue(formData, "default_city"),
        delivery_title: getRequiredFormValue(formData, "delivery_title"),
        delivery_comment: getNullableFormValue(formData, "delivery_comment"),
        delivery_enabled: formData.get("delivery_enabled") === "true",
        free_delivery_from: getNullableFormValue(formData, "free_delivery_from"),
        min_order_amount: getRequiredFormValue(formData, "min_order_amount"),
        pickup_title: getRequiredFormValue(formData, "pickup_title"),
        pickup_comment: getNullableFormValue(formData, "pickup_comment"),
        pickup_enabled: formData.get("pickup_enabled") === "true",
        time_slots_enabled: formData.get("time_slots_enabled") === "true",
        slot_lead_minutes: Number(getRequiredFormValue(formData, "slot_lead_minutes")),
      })
      .then((response) => {
        setSettings(response);
        return true;
      })
      .catch((err: unknown) => {
        setError(getAdminErrorMessage(err, "Не удалось сохранить настройки. Проверьте данные или войдите заново."));
      })
      .finally(() => {
        setIsPending(false);
      });
  };

  return (
    <div className="space-y-6">
      <section className="shift-list-head">
        <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Настройки доставки</h1>
        <p className="hidden lg:block text-text-secondary mt-2">
          Основные правила доставки, самовывоза, цен и клиентских комментариев.
        </p>
      </section>
      <DeliveryTabs />

      {error ? <div role="alert" className="border-border bg-bg-primary text-error rounded-lg border p-4 text-sm font-bold">{error}</div> : null}

      <section className="shift-facts grid gap-4 md:grid-cols-3">
        <SummaryCard
          label="Доставка"
          value={settings.delivery_enabled ? "Включена" : "Отключена"}
        />
        <SummaryCard label="Самовывоз" value={settings.pickup_enabled ? "Включен" : "Отключен"} />
        <SummaryCard label="Валюта" value={settings.currency} />
      </section>

      <form {...changes.bindings}
        className="border-border bg-bg-primary shadow-soft rounded-lg border p-5"
        onSubmit={changes.submit(handleSubmit)}
      >
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <SelectBoolean
            defaultValue={settings.delivery_enabled}
            label="Доставка"
            name="delivery_enabled"
          />
          <SelectBoolean
            defaultValue={settings.pickup_enabled}
            label="Самовывоз"
            name="pickup_enabled"
          />
          <SelectBoolean
            defaultValue={settings.time_slots_enabled}
            label="Временные слоты"
            name="time_slots_enabled"
          />
          <div>
            <Input defaultValue={String(settings.slot_lead_minutes ?? 45)}
              label="За сколько минут закрывать запись"
              name="slot_lead_minutes" type="number" min="0" max="1440" step="1" required />
            <p className="mt-1 text-xs text-slate-500">От 0 до 1 440 минут до начала интервала доставки или самовывоза. При нуле запись открыта до начала интервала.</p>
          </div>
          <Input
            defaultValue={settings.min_order_amount}
            label="Минимальная сумма заказа"
            min="0"
            name="min_order_amount"
            required
            step="0.01"
            type="number"
          />
          <Input
            defaultValue={settings.base_delivery_price}
            label="Базовая цена доставки"
            min="0"
            name="base_delivery_price"
            required
            step="0.01"
            type="number"
          />
          <Input
            defaultValue={settings.free_delivery_from ?? undefined}
            label="Бесплатная доставка от"
            min="0"
            name="free_delivery_from"
            step="0.01"
            type="number"
          />
          <AddressInput admin label="Город по умолчанию" name="default_city" required={false} value={city}
            onChange={setCity} onSelect={item => { setCity(item.city); changes.bindings.onChange(); }} />
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <Input
            defaultValue={settings.delivery_title}
            label="Название доставки"
            name="delivery_title"
            maxLength={255}
            required
          />
          <Input
            defaultValue={settings.pickup_title}
            label="Название самовывоза"
            name="pickup_title"
            maxLength={255}
            required
          />
          <Textarea
            defaultValue={settings.delivery_comment ?? undefined}
            label="Комментарий доставки"
            name="delivery_comment"
          />
          <Textarea
            defaultValue={settings.pickup_comment ?? undefined}
            label="Комментарий самовывоза"
            name="pickup_comment"
          />
        </div>
        <ReadySubmit
          className="bg-accent-primary text-accent-contrast hover:bg-accent-hover mt-5 inline-flex h-11 items-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:opacity-60"
          disabled={!changes.changed || isPending}
          type="submit"
        >
          <Save size={16} />
          Сохранить
        </ReadySubmit>
      </form>
    </div>
  );
};

export const DeliveryTabs = () => {
  return (
    <nav aria-label="Разделы доставки" className="shift-delivery-tabs flex flex-wrap gap-2">
      <TabLink href={ROUTES.ADMIN_DELIVERY_SETTINGS}><span className="hidden sm:inline">Настройки</span><span className="sm:hidden">Правила</span></TabLink>
      <TabLink href={ROUTES.ADMIN_DELIVERY_ZONES}>Зоны</TabLink>
      <TabLink href={ROUTES.ADMIN_DELIVERY_PICKUP_POINTS}>Самовывоз</TabLink>
      <TabLink href={ROUTES.ADMIN_ADDRESS_SEARCH}><span className="hidden sm:inline">Поиск адресов</span><span className="sm:hidden">Адреса</span></TabLink>
    </nav>
  );
};

const TabLink = ({ children, href }: { children: ReactNode; href: string }) => {
  const active = usePathname() === href;
  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={`rounded-lg border px-4 py-2 text-sm font-bold transition-colors ${
        active
          ? "border-accent-primary bg-accent-primary text-accent-contrast"
          : "border-border bg-bg-primary hover:bg-bg-hover"
      }`}
      href={href}
    >
      {children}
    </Link>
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

const Input = ({
  defaultValue,
  label,
  max,
  maxLength,
  min,
  name,
  required = false,
  step,
  type = "text",
}: {
  defaultValue?: string | undefined;
  label: string;
  max?: string;
  maxLength?: number;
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
      defaultValue={defaultValue}
      max={max}
      maxLength={maxLength}
      min={min}
      name={name}
      required={required}
      {...(step === "0.01" ? decimalInputProps() : { step, type })}
    />
  </label>
);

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
      maxLength={1000}
      name={name}
    />
  </label>
);

const SummaryCard = ({ label, value }: { label: string; value: string }) => (
  <article className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
    <p className="text-text-secondary text-sm">{label}</p>
    <p className="text-text-primary mt-2 text-2xl font-bold">{value}</p>
  </article>
);

const getRequiredFormValue = (formData: FormData, key: string): string => {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
};

const getNullableFormValue = (formData: FormData, key: string): string | null => {
  const value = getRequiredFormValue(formData, key);
  return value || null;
};
