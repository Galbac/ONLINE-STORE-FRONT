"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { readFoodInfo } from "@/shared/lib/food-info";
import { AdminSection as FormSection } from "@/shared/ui/AdminSection";
import { FoodFields } from "@/shared/ui/food-fields";

import { useFormChanges, saveInTransition } from "@/shared/lib/useFormChanges";

import { FilePreview, UnitSelect, numberProps, fillSlug } from "@/shared/ui/catalog-fields";
import { useState, useTransition } from "react";
import Link from "next/link";
import { ImagePlus, Save, X } from "lucide-react";
import type { AdminCategoryListItemResponse } from "@/entities/admin-category";
import { adminProductApi } from "@/entities/admin-product";
import type { AdminProductCreateRequest } from "@/entities/admin-product";
import { getStoredAdminAccessToken, getAdminErrorMessage } from "@/shared/api";
import { cn, ROUTES, STORE_SEO_NAME, STORE_SEO_TITLE } from "@/shared/config";

interface AdminProductCreateFormProps {
  categories: AdminCategoryListItemResponse[];
}

interface FormFieldProps {
  children: React.ReactNode;
  label: string;
  required?: boolean;
}

const defaultDecimal = {
  lowStockThreshold: "0",
  minQuantity: "1",
  quantityStep: "1",
};

export const AdminProductCreateForm = ({ categories }: AdminProductCreateFormProps) => {
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const changes = useFormChanges(null, selectedFiles.length > 0);
  const [created, setCreated] = useState<{ id: number; uploaded: number } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleFilesChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    setSelectedFiles(Array.from(event.target.files ?? []));
    event.target.value = "";
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>, leaving: boolean) => {
    event.preventDefault();

    if (isPending) return;
    const payload = created ? null : buildCreatePayload(new FormData(event.currentTarget));
    const validationMessage = payload && validatePayload(payload);

    setValidationError(validationMessage);
    if (validationMessage) {
      setErrorMessage(null);
      setSuccessMessage(null);
      return;
    }

    return saveInTransition(startTransition, async () => {
      let productId = created?.id;
      let uploaded = created?.uploaded ?? 0;
      try {
        setErrorMessage(null);
        setSuccessMessage(null);

        const accessToken = getStoredAdminAccessToken();
        if (payload) productId = (await adminProductApi.create(payload, accessToken)).id;
        if (!productId) return;
        for (const file of selectedFiles) {
          await adminProductApi.addImage(
            productId,
            { file, is_main: uploaded === 0, sort_order: uploaded },
            accessToken,
          );
          uploaded += 1;
          setSelectedFiles((current) => current.filter((item) => item !== file));
        }

        setSuccessMessage("Товар создан.");
        if (!leaving) window.location.replace(ROUTES.ADMIN_PRODUCT_EDIT(productId));
        return true;
      } catch (error: unknown) {
        if (productId) {
          setCreated({ id: productId, uploaded });
          const reason = getAdminErrorMessage(error, "Не удалось загрузить изображение.");
          setErrorMessage(`Товар создан. ${reason.replace(/[.]+$/, "")}. Выберите другой файл или повторите загрузку.`);
          return;
        }
        setErrorMessage(getAdminErrorMessage(error, "Не удалось создать товар. Проверьте поля и попробуйте снова."));
      }
    });
  };

  return (
    <form
      {...changes.bindings}
      className="shift-product space-y-5"
      onChange={event => {
        changes.bindings.onChange();
        if (validationError) setValidationError(validatePayload(buildCreatePayload(new FormData(event.currentTarget))));
      }}
      onSubmit={changes.submit(handleSubmit)}
    >
      <section className="shift-list-head shift-product-head border-border bg-bg-primary rounded-lg border p-5 shadow-soft sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-text-primary sm:text-3xl">
              {created ? "Изображения товара" : "Создание товара"}
            </h1>
            <p className="text-text-secondary mt-2">
              {created ? `Товар №${created.id}. Загружено фото — ${created.uploaded}.` : "После создания укажите остаток в нужном магазине."}
            </p>
          </div>
          <div className="shift-product-actions flex flex-wrap gap-2">
            <Link
              prefetch={false}
              className="border-border hover:bg-bg-hover inline-flex h-11 items-center justify-center rounded-lg border px-4 text-sm font-bold transition"
              href={created ? ROUTES.ADMIN_PRODUCT_EDIT(created.id) : ROUTES.ADMIN_PRODUCTS}
            >
              {created ? "Открыть товар" : "Отмена"}
            </Link>
            <ReadySubmit check={form => created !== null || !validatePayload(buildCreatePayload(new FormData(form)))}
              className={cn(
                "bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:cursor-wait disabled:opacity-65",
                isPending && "opacity-75",
              )}
              data-quick-save
              type="submit"
              disabled={isPending || (created !== null && selectedFiles.length === 0)}
            >
              <Save size={18} />
              {isPending ? "Сохраняем..." : created ? "Повторить загрузку" : "Создать"}
            </ReadySubmit>
          </div>
        </div>

        {errorMessage || validationError ? (
          <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-error">{errorMessage ?? validationError}</p>
        ) : null}
        {successMessage ? (
          <p className="mt-5 rounded-lg bg-green-50 px-4 py-3 text-sm text-success">
            {successMessage}
          </p>
        ) : null}
      </section>

      <section className={cn("grid gap-6", !created && "xl:grid-cols-[minmax(0,1fr)_360px]")}>
        <fieldset className="min-w-0 space-y-6" disabled={!!created} hidden={!!created}>
          <FormSection className="shift-product-part" title="Основное" initiallyOpen>
            <div className="grid gap-4 md:grid-cols-2">
              <FormField label="Название" required>
                <TextInput autoComplete="off" onChange={fillSlug} name="name" placeholder="Например: Яблоки Гала" />
              </FormField>
              <FormField label="Категория" required>
                <select
                  className="border-border focus:border-accent-primary h-11 w-full rounded-lg border bg-bg-primary px-3 text-sm outline-none transition"
                  name="category_id"
                  defaultValue=""
                  required
                >
                  <option value="" disabled>Выберите категорию</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Единица измерения" required>
                <UnitSelect />
              </FormField>
              <FormField label="Тип товара" required>
                <select
                  className="border-border focus:border-accent-primary h-11 w-full rounded-lg border bg-bg-primary px-3 text-sm outline-none transition"
                  defaultValue="piece"
                  name="product_type"
                >
                  <option value="piece">Штучный</option>
                  <option value="weight">Весовой</option>
                </select>
              </FormField>
              <FormField label="Артикул">
                <TextInput name="sku" placeholder="Артикул" />
              </FormField>
              <FormField label="Штрихкод">
                <TextInput name="barcode" placeholder="Штрихкод" />
              </FormField>
              <FormField label="Адрес страницы" required>
                <TextInput name="slug" placeholder="yabloki-gala" />
              </FormField>
            </div>
            <FormField label="Описание">
              <textarea
                className="border-border focus:border-accent-primary min-h-28 w-full rounded-lg border bg-transparent px-3 py-3 text-sm outline-none transition placeholder:text-text-muted"
                name="description"
                placeholder="Описание товара"
              />
            </FormField>
          </FormSection>

          <FormSection className="shift-product-part" title="Цена и остатки">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <FormField label="Цена, ₽" required>
                <TextInput inputMode="decimal" name="price" placeholder="0.00" />
              </FormField>
              <FormField label="Цена до скидки, ₽">
                <TextInput inputMode="decimal" name="old_price" placeholder="Без скидки" aria-describedby="product-price-hint" />
                <span className="shift-price-hint" id="product-price-hint">
                  Укажите сумму выше текущей цены или оставьте поле пустым.
                </span>
              </FormField>
              <FormField label="Шаг заказа" required>
                <TextInput
                  defaultValue={defaultDecimal.quantityStep}
                  inputMode="decimal"
                  name="quantity_step"
                />
              </FormField>
              <FormField label="Минимум в заказе" required>
                <TextInput
                  defaultValue={defaultDecimal.minQuantity}
                  inputMode="decimal"
                  name="min_quantity"
                />
              </FormField>
              <FormField label="Порог пополнения" required>
                <TextInput
                  defaultValue={defaultDecimal.lowStockThreshold}
                  inputMode="decimal"
                  name="low_stock_threshold"
                />
              </FormField>
            </div>
          </FormSection>

          <FormSection className="shift-product-part" title="Состав и пищевая ценность">
            <FoodFields />
          </FormSection>


        </fieldset>

        <div className="min-w-0 space-y-6">
          {!created && (
            <FormSection className="shift-product-part" title="Статусы">
              <div className="space-y-4">
                <CheckboxField defaultChecked label="Показывать в каталоге" name="is_active" />
                <CheckboxField defaultChecked label="Продажа разрешена" name="is_available" />
                <p className="text-sm leading-5 text-text-secondary">Настройки действуют во всех магазинах на сайте и в приложении. Если остановить продажу, остатки сохранятся.</p>
              </div>
            </FormSection>
          )}

          <FormSection className="shift-product-part" title="Изображения" initiallyOpen={!!created}>
            <label className="border-border hover:bg-bg-hover flex min-h-32 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed p-5 text-center transition">
              <ImagePlus className="text-accent-primary" size={28} />
              <span className="mt-3 text-sm font-bold text-text-primary">Загрузить изображения</span>
              <span className="text-text-muted mt-1 text-xs">
                {created?.uploaded ? "Обложка уже сохранена" : "Первое изображение станет главным"}
              </span>
              <input
                className="sr-only"
                multiple
                name="images"
                disabled={isPending}
                type="file"
                accept="image/*"
                onChange={handleFilesChange}
              />
            </label>

            {selectedFiles.length > 0 ? (
              <div className="mt-4 space-y-2">
                {selectedFiles.map((file) => (
                  <div
                    className="border-border flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm"
                    key={`${file.name}-${file.size}`}
                  >
                    <div className="min-w-0 flex-1">
                      <FilePreview file={file} />
                      <p className="mt-1 text-sm font-medium wrap-anywhere">{file.name}</p>
                    </div>
                    <span className="text-text-muted shrink-0">{formatFileSize(file.size)}</span>
                  </div>
                ))}
                <button
                  className="text-text-secondary hover:text-error inline-flex items-center gap-2 text-sm font-bold transition"
                  type="button"
                  onClick={() => setSelectedFiles([])}
                >
                  <X size={16} />
                  Очистить
                </button>
              </div>
            ) : null}
          </FormSection>
        </div>
      </section>
    </form>
  );
};

const FormField = ({ children, label, required = false }: FormFieldProps) => {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-bold">
        {label} {required ? <span className="text-error">*</span> : null}
      </span>
      {children}
    </label>
  );
};

interface TextInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  name: string;
}

const TextInput = ({ className, type = "text", ...props }: TextInputProps) => {
  return (
    <input
      className={cn(
        "border-border focus:border-accent-primary h-11 w-full rounded-lg border bg-transparent px-3 text-sm outline-none transition placeholder:text-text-muted",
        className,
      )}
      type={type}
      {...props}
      {...numberProps(props.name)}
    />
  );
};

const CheckboxField = ({
  defaultChecked,
  label,
  name,
}: {
  defaultChecked?: boolean;
  label: string;
  name: string;
}) => {
  return (
    <label className="flex items-center justify-between gap-4 rounded-lg bg-bg-secondary px-4 py-3">
      <span className="font-bold">{label}</span>
      <input
        className="size-5 rounded accent-[var(--color-accent-primary)]"
        defaultChecked={defaultChecked}
        name={name}
        type="checkbox"
        value="true"
      />
    </label>
  );
};

const buildCreatePayload = (formData: FormData): AdminProductCreateRequest => {
  const name = getRequiredString(formData, "name");
  const suffix = ` — купить с доставкой | ${STORE_SEO_TITLE}`;
  const metaTitle = name.slice(0, 255 - suffix.length) + suffix;
  const metaDescription = `Купить ${name} в интернет-магазине «${STORE_SEO_NAME}». Заказывайте продукты с доставкой на дом.`;

  const payload: AdminProductCreateRequest = {
    category_id: Number(getOptionalString(formData, "category_id")),
    is_active: formData.get("is_active") === "true",
    is_available: formData.get("is_available") === "true",
    low_stock_threshold: getRequiredString(formData, "low_stock_threshold"),
    min_quantity: getRequiredString(formData, "min_quantity"),
    name: getRequiredString(formData, "name"),
    price: getRequiredString(formData, "price"),
    product_type: getRequiredString(formData, "product_type"),
    quantity_step: getRequiredString(formData, "quantity_step"),
    slug: getRequiredString(formData, "slug"),
    stock_quantity: "0",
    unit: getRequiredString(formData, "unit"),
  };

  const categoryId = Number(getOptionalString(formData, "category_id"));

  if (Number.isInteger(categoryId) && categoryId > 0) {
    payload.category_id = categoryId;
  }

  setOptionalValue(payload, "barcode", getOptionalString(formData, "barcode"));
  payload.food_info = readFoodInfo(formData);
  setOptionalValue(payload, "description", getOptionalString(formData, "description"));
  setOptionalValue(payload, "old_price", getOptionalString(formData, "old_price"));
  setOptionalValue(payload, "sku", getOptionalString(formData, "sku"));

  if (metaTitle || metaDescription) {
    payload.seo = {
      meta_description: metaDescription,
      meta_title: metaTitle,
    };
  }

  return payload;
};

const validatePayload = (payload: AdminProductCreateRequest): string | null => {
  if (!Number.isInteger(payload.category_id) || payload.category_id < 1) return "Выберите категорию товара.";
  if (payload.name.length < 2) {
    return "Введите название товара.";
  }

  if (payload.slug.length < 2) {
    return "Введите адрес страницы товара.";
  }

  if (!isPositiveNumber(payload.price)) {
    return "Введите корректную цену.";
  }

  if (payload.old_price && Number(payload.old_price) <= Number(payload.price)) {
    return "Цена до скидки должна быть выше текущей. Если скидки нет, оставьте поле пустым.";
  }

  if (!payload.unit) {
    return "Введите единицу измерения.";
  }

  return null;
};

const setOptionalValue = (
  payload: AdminProductCreateRequest,
  key: "barcode" | "description" | "old_price" | "sku",
  value: string | null,
): void => {
  if (value) {
    payload[key] = value;
  }
};

const getRequiredString = (formData: FormData, key: string): string => {
  return String(formData.get(key) ?? "").trim();
};

const getOptionalString = (formData: FormData, key: string): string | null => {
  const value = getRequiredString(formData, key);

  return value.length > 0 ? value : null;
};

const isPositiveNumber = (value: string): boolean => {
  const amount = Number(value);

  return Number.isFinite(amount) && amount > 0;
};

const formatFileSize = (size: number): string => {
  if (size < 1024 * 1024) {
    return `${Math.max(Math.round(size / 1024), 1)} КБ`;
  }

  return `${(size / (1024 * 1024)).toFixed(1)} МБ`;
};
