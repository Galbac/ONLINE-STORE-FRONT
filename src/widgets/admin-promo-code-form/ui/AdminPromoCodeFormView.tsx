"use client";

import { AdminSection } from "@/shared/ui/AdminSection";
import { useFormChanges } from "@/shared/lib/useFormChanges";
import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Save } from "lucide-react";
import type { AdminCategoryListItemResponse } from "@/entities/admin-category";
import type { AdminProductListItemResponse } from "@/entities/admin-product";
import {
  adminPromoCodeApi,
  type AdminPromoCodeDetailResponse,
  type AdminPromoCodePayload,
} from "@/entities/admin-promo-code";
import { ROUTES } from "@/shared/config";
import { getAdminErrorMessage } from "@/shared/api";
import { AdminApiError } from "@/shared/api/adminClient";

interface AdminPromoCodeFormViewProps {
  categories: AdminCategoryListItemResponse[];
  products: AdminProductListItemResponse[];
  promoCode?: AdminPromoCodeDetailResponse;
}

const validatePromoCode = (payload: AdminPromoCodePayload): string | null => {
  const codeLength = Array.from(String(payload.code ?? "").toUpperCase()).length;
  if (codeLength < 2 || codeLength > 50) {
    return "Код должен содержать от 2 до 50 символов.";
  }
  if (
    typeof payload.starts_at === "string" &&
    typeof payload.ends_at === "string" &&
    new Date(payload.starts_at).getTime() >= new Date(payload.ends_at).getTime()
  ) {
    return "Дата начала должна быть строго раньше даты окончания.";
  }
  const value = Number(payload.discount_value);
  if (payload.discount_type === "percent" && (!Number.isFinite(value) || value < 1 || value > 100)) {
    return "Размер процентной скидки должен быть от 1 до 100%.";
  }
  return null;
};

export const AdminPromoCodeFormView = ({
  categories,
  products,
  promoCode,
}: AdminPromoCodeFormViewProps) => {
  const changes = useFormChanges(promoCode);
  const isEditMode = Boolean(promoCode);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const [selectedProductIds, setSelectedProductIds] = useState(
    () => new Set((promoCode?.products ?? []).map((product) => product.id)),
  );

  const [selectedCategoryIds, setSelectedCategoryIds] = useState(
    () => new Set((promoCode?.categories ?? []).map((category) => category.id)),
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>, leaving: boolean) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const payload = createPromoCodePayload(formData, promoCode?.show_in_app);

    const validationMessage = validatePromoCode(payload);
    setValidationError(validationMessage);
    setError(null);
    if (validationMessage) return;

    setIsPending(true);
    const request =
      promoCode === undefined
        ? adminPromoCodeApi.create(payload)
        : adminPromoCodeApi.update(promoCode.id, payload);

    return request
      .then((response) => {
        if (!leaving) window.location.assign(ROUTES.ADMIN_PROMO_CODE_EDIT(response.id));
        return true;
      })
      .catch((submitError: unknown) => {
        if (submitError instanceof AdminApiError && submitError.detail) {
          setError(submitError.detail);
        } else {
          setError(getAdminErrorMessage(submitError, "Не удалось сохранить промокод. Проверьте поля и права доступа."));
        }
      })
      .finally(() => {
        setIsPending(false);
      });
  };

  return (
    <div className="space-y-6">
      <section>
        <Link
      prefetch={false}
          className="text-text-secondary hover:text-accent-primary inline-flex items-center gap-2 text-sm font-bold transition"
          href={ROUTES.ADMIN_PROMO_CODES}
        >
          <ArrowLeft size={16} />
          Промокоды
        </Link>
        <h1 className="text-text-primary mt-3 text-2xl font-bold sm:text-3xl">
          {isEditMode ? "Редактирование промокода" : "Создание промокода"}
        </h1>
      </section>

      {validationError || error ? <Alert tone="error">{validationError ?? error}</Alert> : null}

      <form
        {...changes.bindings}
        className="space-y-6"
        onChange={event => {
          changes.bindings.onChange();
          if (validationError) {
            const payload = createPromoCodePayload(new FormData(event.currentTarget), promoCode?.show_in_app);
            setValidationError(validatePromoCode(payload));
          }
        }}
        onSubmit={changes.submit(handleSubmit)}
      >
        <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-6">
            <Card initiallyOpen title="Условия промокода">
              <div className="grid gap-4 md:grid-cols-2">
                <Input defaultValue={promoCode?.code} label="Код (2–50 символов)" name="code" required />
                <Input defaultValue={promoCode?.name ?? undefined} label="Название" name="name" required={!isEditMode} />
                <label className="block">
                  <span className="mb-2 block text-sm font-bold">Тип скидки</span>
                  <select
                    className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
                    defaultValue={promoCode?.discount_type === "fixed" ? "fixed_amount" : (promoCode?.discount_type ?? "percent")}
                    name="discount_type"
                  >
                    <option value="percent">Процент (%)</option>
                    <option value="fixed_amount">Фиксированная сумма (₽)</option>
                  </select>
                </label>
                <Input
                  defaultValue={promoCode?.discount_value}
                  label="Значение скидки"
                  min="0.01"
                  name="discount_value"
                  required
                  step="0.01"
                  type="number"
                />
                <Input
                  defaultValue={promoCode?.min_order_amount ?? undefined}
                  label="Минимальная сумма заказа"
                  min="0"
                  name="min_order_amount"
                  step="0.01"
                  type="number"
                />
                <Input
                  defaultValue={promoCode?.max_discount_amount ?? undefined}
                  label="Максимальная скидка"
                  min="0"
                  name="max_discount_amount"
                  step="0.01"
                  type="number"
                />
                <Input
                  defaultValue={toStringValue(promoCode?.usage_limit)}
                  label="Общий лимит"
                  min="1"
                  name="usage_limit"
                  step="1"
                  type="number"
                />
                <Input
                  defaultValue={toStringValue(promoCode?.user_usage_limit)}
                  label="Лимит на пользователя"
                  min="1"
                  name="user_usage_limit"
                  step="1"
                  type="number"
                />
                <Input
                  defaultValue={toDateTimeLocalValue(promoCode?.starts_at)}
                  label="Дата начала"
                  name="starts_at"
                  type="datetime-local"
                />
                <Input
                  defaultValue={toDateTimeLocalValue(promoCode?.ends_at)}
                  label="Дата окончания"
                  name="ends_at"
                  type="datetime-local"
                />
                <label className="block">
                  <span className="mb-2 block text-sm font-bold">Активность</span>
                  <select
                    className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
                    defaultValue={String(promoCode?.is_active ?? true)}
                    name="is_active"
                  >
                    <option value="true">Активен</option>
                    <option value="false">Неактивен</option>
                  </select>
                </label>
              </div>
              <Textarea
                defaultValue={promoCode?.description ?? undefined}
                label="Описание"
                name="description"
              />
              <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl bg-emerald-50 p-4">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-emerald-700" name="show_in_app"
                  defaultChecked={promoCode?.show_in_app === true} />
                <span className="min-w-0 text-sm font-bold">
                  Показать в разделе «Купоны» приложения
                  <span className="mt-1 block text-xs font-normal leading-relaxed text-slate-600">
                    Все вошедшие покупатели увидят код, название, описание и условия скидки.
                    Для персональных и служебных кодов оставьте выключенным.
                  </span>
                </span>
              </label>
            </Card>

            <Card title="Ограничения по товарам">
              <MultiSelect
                name="product_ids"
                onSelectionChange={setSelectedProductIds}
                options={products.map((product) => ({
                  id: product.id,
                  label: `${product.name} · ${product.price} ₽`,
                  selected: selectedProductIds.has(product.id),
                }))}
              />
            </Card>

            <Card title="Ограничения по категориям">
              <MultiSelect
                name="category_ids"
                onSelectionChange={setSelectedCategoryIds}
                options={categories.map((category) => ({
                  id: category.id,
                  label: category.name,
                  selected: selectedCategoryIds.has(category.id),
                }))}
              />
            </Card>
          </div>

          <div className="space-y-6">
            <Card title="Сводка">
              <div className="space-y-3">
                <DetailRow label="Выбрано товаров" value={selectedProductIds.size.toLocaleString("ru-RU")} />
                <DetailRow label="Выбрано категорий" value={selectedCategoryIds.size.toLocaleString("ru-RU")} />
                {promoCode ? (
                  <>
                    <DetailRow label="Номер" value={String(promoCode.id)} />
                    <DetailRow label="Использований" value={String(promoCode.usage_count)} />
                  </>
                ) : null}
              </div>
            </Card>

            <Card initiallyOpen title="Сохранение">
              <button
                className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:opacity-60"
                disabled={(isEditMode && !changes.changed) || isPending}
                type="submit"
              >
                <Save size={16} />
                {isEditMode ? "Сохранить" : "Создать промокод"}
              </button>
              <Link
      prefetch={false}
                className="border-border hover:bg-bg-hover mt-3 inline-flex h-11 w-full items-center justify-center rounded-lg border px-4 text-sm font-bold transition"
                href={ROUTES.ADMIN_PROMO_CODES}
              >
                Отмена
              </Link>
            </Card>
          </div>
        </section>
      </form>
    </div>
  );
};

const MultiSelect = ({
  name,
  onSelectionChange,
  options,
}: {
  name: string;
  onSelectionChange: (ids: Set<number>) => void;
  options: Array<{
    id: number;
    label: string;
    selected: boolean;
  }>;
}) => {
  if (options.length === 0) {
    return <p className="text-text-secondary">Нет данных.</p>;
  }

  return (
    <select
      className="border-border focus:border-accent-primary bg-bg-primary min-h-48 w-full rounded-lg border px-3 py-2 text-sm transition outline-none"
      value={options.filter((option) => option.selected).map((option) => String(option.id))}
      onChange={(event) => onSelectionChange(new Set(Array.from(event.currentTarget.selectedOptions, (option) => Number(option.value))))}
      multiple
      aria-label={name === "product_ids" ? "Товары промокода" : "Категории промокода"}
      name={name}
    >
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </select>
  );
};

const Card = ({ children, title, initiallyOpen }: { children: ReactNode; title: string; initiallyOpen?: boolean }) => (
  <AdminSection title={title} initiallyOpen={initiallyOpen ?? false} className="shift-product-part min-w-0">
    {children}
  </AdminSection>
);

const DetailRow = ({ label, value }: { label: string; value: string }) => {
  return (
    <div className="flex items-start justify-between gap-4 text-sm">
      <span className="text-text-muted">{label}</span>
      <span className="text-text-primary text-right font-bold">{value}</span>
    </div>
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
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-bold">{label}</span>
      <input
        className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
        defaultValue={defaultValue}
        min={min}
        minLength={name === "code" ? 2 : undefined}
        maxLength={name === "code" ? 50 : undefined}
        name={name}
        required={required}
        step={step}
        type={type}
      />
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
}) => {
  return (
    <label className="mt-4 block">
      <span className="mb-2 block text-sm font-bold">{label}</span>
      <textarea
        className="border-border focus:border-accent-primary bg-bg-primary min-h-28 w-full resize-y rounded-lg border px-3 py-3 text-sm transition outline-none"
        defaultValue={defaultValue}
        name={name}
      />
    </label>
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

const createPromoCodePayload = (formData: FormData, published = false): AdminPromoCodePayload => {
  const showInApp = formData.has("show_in_app");
  return {
    ...(showInApp !== published ? { show_in_app: showInApp } : {}),
    category_ids: getNumberArrayFormValue(formData, "category_ids"),
    code: getRequiredFormValue(formData, "code"),
    description: getNullableFormValue(formData, "description"),
    discount_type: getRequiredFormValue(formData, "discount_type"),
    discount_value: getRequiredFormValue(formData, "discount_value"),
    ends_at: getNullableDateTimeFormValue(formData, "ends_at"),
    is_active: formData.get("is_active") === "true",
    max_discount_amount: getNullableFormValue(formData, "max_discount_amount"),
    min_order_amount: getNullableFormValue(formData, "min_order_amount"),
    name: getNullableFormValue(formData, "name"),
    product_ids: getNumberArrayFormValue(formData, "product_ids"),
    starts_at: getNullableDateTimeFormValue(formData, "starts_at"),
    usage_limit: getNullableNumberFormValue(formData, "usage_limit"),
    user_usage_limit: getNullableNumberFormValue(formData, "user_usage_limit"),
  };
};

const getRequiredFormValue = (formData: FormData, key: string): string => {
  const value = formData.get(key);

  return typeof value === "string" ? value.trim() : "";
};

const getNullableFormValue = (formData: FormData, key: string): string | null => {
  const value = getRequiredFormValue(formData, key);

  return value || null;
};

const getNullableNumberFormValue = (formData: FormData, key: string): number | null => {
  const rawValue = getRequiredFormValue(formData, key);
  if (!rawValue) return null;
  const value = Number(rawValue);

  return Number.isInteger(value) && value >= 0 ? value : null;
};

const getNumberArrayFormValue = (formData: FormData, key: string): number[] => {
  return formData
    .getAll(key)
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0);
};

const getNullableDateTimeFormValue = (formData: FormData, key: string): string | null => {
  const value = getRequiredFormValue(formData, key);

  if (!value) {
    return null;
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? value : date.toISOString();
};

const toDateTimeLocalValue = (value?: string | null): string | undefined => {
  if (!value) {
    return undefined;
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return undefined;
  }

  const offsetMs = date.getTimezoneOffset() * 60 * 1000;

  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
};

const toStringValue = (value?: number | null): string | undefined => {
  return value === null || value === undefined ? undefined : String(value);
};
