"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { decimalInputProps } from "@/shared/lib/decimal-input";
import { OfferTargets, type OfferItem } from "@/features/offer-targets";
import { AdminSection } from "@/shared/ui/AdminSection";
import { offerDateInput, offerDatePayload } from "@/shared/lib/admin-offer-time";
import { useFormChanges } from "@/shared/lib/useFormChanges";
import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Save } from "lucide-react";
import {
  adminDiscountApi,
  type AdminDiscountDetailResponse,
  type AdminDiscountPayload,
} from "@/entities/admin-discount";
import { ROUTES } from "@/shared/config";
import { getAdminErrorMessage } from "@/shared/api";

interface AdminDiscountFormViewProps {
  discount?: AdminDiscountDetailResponse;
}

export const AdminDiscountFormView = ({
  discount,
}: AdminDiscountFormViewProps) => {
  const changes = useFormChanges(discount?.id, false, discount?.is_active);
  const isEditMode = Boolean(discount);
  const [targetType, setTargetType] = useState(discount?.type ?? "product");
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedProducts, setSelectedProducts] = useState<OfferItem[]>(discount?.products ?? []);
  const [selectedCategories, setSelectedCategories] = useState<OfferItem[]>(discount?.categories ?? []);

  const handleSubmit = (event: FormEvent<HTMLFormElement>, leaving: boolean) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    if (targetType !== "cart" && !formData.has("product_ids") && !formData.has("category_ids")) {
      setError(targetType === "product" ? "Выберите хотя бы один товар." :
        targetType === "category" ? "Выберите хотя бы одну категорию." : "Выберите товар или категорию.");
      const picker = event.currentTarget.querySelector<HTMLButtonElement>("[data-offer-target]");
      const section = picker?.closest("details");
      if (section) section.open = true;
      picker?.focus({ preventScroll: true });
      picker?.scrollIntoView({ block: "center" });
      return;
    }
    const payload = createDiscountPayload(formData, discount);
    if (
      typeof payload.starts_at === "string" &&
      typeof payload.ends_at === "string" &&
      Date.parse(payload.starts_at) >= Date.parse(payload.ends_at)
    ) {
      setError("Окончание скидки должно быть позже начала.");
      const end = event.currentTarget.querySelector<HTMLInputElement>("[name=ends_at]");
      const section = end?.closest("details");
      if (section) section.open = true;
      end?.focus();
      return;
    }

    setIsPending(true);
    setError(null);

    const request =
      discount === undefined
        ? adminDiscountApi.create(payload)
        : adminDiscountApi.update(discount.id, payload);

    return request
      .then((response) => {
        if (!leaving) window.location.assign(ROUTES.ADMIN_DISCOUNT_EDIT(response.id));
        return true;
      })
      .catch((submitError: unknown) => {
        setError(getAdminErrorMessage(submitError, "Не удалось сохранить скидку. Проверьте поля и права доступа."));
      })
      .finally(() => {
        setIsPending(false);
      });
  };

  return (
    <div className="space-y-6">
      {isEditMode ? (
        <h2 id="discount-editor" tabIndex={-1} className="text-text-primary scroll-mt-24 text-2xl font-bold">
          Редактирование скидки
        </h2>
      ) : (
        <section className="shift-list-head shift-record-head">
          <Link
            prefetch={false}
            className="text-text-secondary hover:text-accent-primary inline-flex items-center gap-2 text-sm font-bold transition"
            href={ROUTES.ADMIN_DISCOUNTS}
          >
            <ArrowLeft size={16} />
            Скидки
          </Link>
          <h1 className="text-text-primary mt-3 text-2xl font-bold sm:text-3xl">
            Создание скидки
          </h1>
        </section>
      )}

      {error ? <Alert tone="error">{error}</Alert> : null}

      <form {...changes.bindings} className="space-y-6" onSubmit={changes.submit(handleSubmit)}>
        <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-6">
            <Card initiallyOpen title="Условия скидки">
              {isEditMode && <input name="type" type="hidden" value={targetType} />}
              <div className="grid gap-4 md:grid-cols-2">
                <Input defaultValue={discount?.name} label="Название" name="name" required />
                <label className="block">
                  <span className="mb-2 block text-sm font-bold">Тип скидки</span>
                  <select
                    className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
                    disabled={isEditMode}
                    name="type"
                    onChange={(event) => {
                      setTargetType(event.target.value);
                      setError(null);
                    }}
                    value={targetType}
                  >
                    <option value="product">Товар</option>
                    <option value="category">Категория</option>
                    <option value="cart">Корзина</option>
                    {targetType === "catalog" && <option value="catalog">Товары и категории</option>}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm font-bold">Расчет</span>
                  <select
                    className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
                    defaultValue={discount?.discount_type === "fixed" ? "fixed_amount" : (discount?.discount_type ?? "percent")}
                    name="discount_type"
                  >
                    <option value="percent">Процент (%)</option>
                    <option value="fixed_amount">Фиксированная сумма (₽)</option>
                    <option value="fixed_price">Фиксированная цена (₽)</option>
                  </select>
                </label>
                <Input
                  defaultValue={discount?.discount_value}
                  label="Значение"
                  min="0"
                  name="discount_value"
                  required
                  step="0.01"
                  type="number"
                />
                <Input
                  defaultValue={offerDateInput(discount?.starts_at)}
                  label="Начало · МСК"
                  name="starts_at"
                  type="datetime-local"
                />
                <Input
                  defaultValue={offerDateInput(discount?.ends_at)}
                  label="Окончание · МСК"
                  name="ends_at"
                  type="datetime-local"
                />
                <label className="block">
                  <span className="mb-2 block text-sm font-bold">Активность</span>
                  <select
                    key={String(discount?.is_active)}
                    className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
                    defaultValue={String(discount?.is_active ?? true)}
                    data-saved-value={String(discount?.is_active ?? true)}
                    name="is_active"
                  >
                    <option value="true">Активна</option>
                    <option value="false">Неактивна</option>
                  </select>
                </label>
              </div>
            </Card>

            <Card initiallyOpen title="Условия по товарам">
              {targetType === "cart" && <p className="text-text-secondary text-sm">Скидка на всю корзину.</p>}
              {targetType !== "category" && targetType !== "cart" && (
                <OfferTargets name="product_ids" selected={selectedProducts}
                  onChange={items => {
                    setSelectedProducts(items);
                    changes.bindings.onChange();
                    setError(null);
                  }} />
              )}
              {targetType !== "product" && targetType !== "cart" && (
                <OfferTargets name="category_ids" selected={selectedCategories}
                  onChange={items => {
                    setSelectedCategories(items);
                    changes.bindings.onChange();
                    setError(null);
                  }} />
              )}
            </Card>
          </div>

          <div className="space-y-6">
            <Card title="Сводка">
              <div className="space-y-3">
                <DetailRow label="Выбрано товаров" value={(targetType === "cart" || targetType === "category" ? 0 : selectedProducts.length).toLocaleString("ru-RU")} />
                <DetailRow label="Выбрано категорий" value={(targetType === "cart" || targetType === "product" ? 0 : selectedCategories.length).toLocaleString("ru-RU")} />
                {discount ? (
                  <>
                    <DetailRow label="Номер" value={String(discount.id)} />
                    <DetailRow label="Обновлена" value={formatNullableDate(discount.updated_at)} />
                  </>
                ) : null}
              </div>
            </Card>

            <div className="shift-product-part lg:sticky lg:top-24">
              <h2 className="mb-5 hidden text-xl font-bold lg:block">Сохранение</h2>
              <ReadySubmit check={form => {
                  const data = new FormData(form);
                  if (targetType !== "cart" && !data.has("product_ids") && !data.has("category_ids")) return false;
                  const { starts_at, ends_at } = createDiscountPayload(data, discount);
                  return typeof starts_at !== "string" || typeof ends_at !== "string" || Date.parse(starts_at) < Date.parse(ends_at);
                }}
                className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:opacity-60"
                disabled={(isEditMode && !changes.changed) || isPending}
                data-quick-save
                type="submit"
              >
                <Save size={16} />
                {isPending ? "Сохраняем…" : isEditMode ? "Сохранить" : "Создать скидку"}
              </ReadySubmit>
              <Link
                prefetch={false}
                className="border-border hover:bg-bg-hover mt-3 inline-flex h-11 w-full items-center justify-center rounded-lg border px-4 text-sm font-bold transition"
                href={ROUTES.ADMIN_DISCOUNTS}
              >
                Отмена
              </Link>
            </div>
          </div>
        </section>
      </form>
    </div>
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
        name={name}
        required={required}
        {...(step === "0.01" ? decimalInputProps() : { step, type })}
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

const createDiscountPayload = (formData: FormData, discount?: AdminDiscountDetailResponse): AdminDiscountPayload => {
  const type = getRequiredFormValue(formData, "type");
  const payload: AdminDiscountPayload = {
    discount_type: getRequiredFormValue(formData, "discount_type"),
    discount_value: getRequiredFormValue(formData, "discount_value"),
    ends_at: offerDatePayload(formData, "ends_at", discount?.ends_at),
    is_active: formData.get("is_active") === "true",
    name: getRequiredFormValue(formData, "name"),
    starts_at: offerDatePayload(formData, "starts_at", discount?.starts_at),
    type,
  };

  if (type === "product") {
    payload.product_ids = getNumberArrayFormValue(formData, "product_ids");
    payload.category_ids = [];
  }

  if (type === "category") {
    payload.category_ids = getNumberArrayFormValue(formData, "category_ids");
    payload.product_ids = [];
  }

  if (type === "cart") {
    payload.category_ids = [];
    payload.product_ids = [];
  }

  if (type === "catalog") {
    payload.product_ids = getNumberArrayFormValue(formData, "product_ids");
    payload.category_ids = getNumberArrayFormValue(formData, "category_ids");
  }

  return payload;
};

const getRequiredFormValue = (formData: FormData, key: string): string => {
  const value = formData.get(key);

  return typeof value === "string" ? value.trim() : "";
};

const getNumberArrayFormValue = (formData: FormData, key: string): number[] => {
  return formData
    .getAll(key)
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0);
};

const formatNullableDate = (value?: string | null): string => {
  if (!value) {
    return "-";
  }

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
