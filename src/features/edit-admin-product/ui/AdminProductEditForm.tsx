"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { readFoodInfo } from "@/shared/lib/food-info";
import { AdminSection as FormSection } from "@/shared/ui/AdminSection";
import { FoodFields } from "@/shared/ui/food-fields";

import { useFormChanges, saveInTransition } from "@/shared/lib/useFormChanges";
import { FilePreview, UnitSelect, numberProps } from "@/shared/ui/catalog-fields";
import { confirmAction } from "@/shared/ui/action-dialog";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ImagePlus, Save, Store, Trash2, X } from "lucide-react";
import type { AdminCategoryListItemResponse } from "@/entities/admin-category";
import { adminProductApi } from "@/entities/admin-product";
import type {
  AdminProductDetailResponse,
  AdminProductImageResponse,
  AdminProductUpdateRequest,
} from "@/entities/admin-product";
import { AdminApiError, getStoredAdminAccessToken, getAdminErrorMessage } from "@/shared/api";
import { cn, ROUTES, STORE_SEO_NAME, STORE_SEO_TITLE } from "@/shared/config";
import { formatSyncStatus } from "@/shared/lib/format";
import { useIsHydrated } from "@/shared/lib/hooks";

interface AdminProductEditFormProps {
  viewsButton: React.ReactNode;
  canUpdate: boolean;
  removed?: boolean;
  canDelete: boolean;
  canDeleteUpload: boolean;
  onSaved: (leaving: boolean) => Promise<void>;
  categories: AdminCategoryListItemResponse[];
  product: AdminProductDetailResponse;
}

interface FormFieldProps {
  children: React.ReactNode;
  label: string;
  required?: boolean;
}

export const AdminProductEditForm = ({ viewsButton, removed = false, canUpdate, canDelete, canDeleteUpload, categories, onSaved, product }: AdminProductEditFormProps) => {
  const isHydrated = useIsHydrated();
  // Удалённая карточка могла остаться в кэше переходов вместе со старым списком.
  const BackLink = removed ? "a" : Link;
  const removedAlert = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (removed) removedAlert.current?.focus();
  }, [removed]);
  const [images, setImages] = useState<AdminProductImageResponse[]>(sortImages(product.images ?? []));
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const changes = useFormChanges(canUpdate ? product.id : null, canUpdate && selectedFiles.length > 0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setImages(sortImages(product.images ?? []));
  }, [product.images]);

  const handleFilesChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    setSelectedFiles(Array.from(event.target.files ?? []));
    event.target.value = "";
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>, leaving: boolean) => {
    event.preventDefault();
    if (!canUpdate) return;
    const payload = changes.changed ? buildUpdatePayload(new FormData(event.currentTarget)) : null;
    const validationMessage = payload ? validatePayload(payload) : null;

    setValidationError(validationMessage);
    if (validationMessage) {
      setErrorMessage(null);
      setSuccessMessage(null);
      return;
    }

    return saveInTransition(startTransition, async () => {
      try {
        const accessToken = getStoredAdminAccessToken();

        setErrorMessage(null);
        setSuccessMessage(null);

        if (payload) {
          await adminProductApi.update(product.id, payload, accessToken);
          await adminProductApi.updateAvailability(
            product.id,
            {
              is_available: payload.is_available ?? product.is_available,
            },
            accessToken,
          );
          await onSaved(leaving);
        }
        for (let index = 0; index < selectedFiles.length; index += 1) {
          const file = selectedFiles[index];
          if (!file) {
            continue;
          }
          const uploaded = await adminProductApi.addImage(
            product.id,
            {
              file,
              is_main: images.length === 0 && index === 0,
              sort_order: images.length + index,
            },
            accessToken,
          );
          setImages(current => current.some(image => image.id === uploaded.id)
            ? current
            : sortImages([...current, uploaded]));
          setSelectedFiles(current => current.filter(selected => selected !== file));
        }

        return true;
      } catch (error: unknown) {
        setErrorMessage(getAdminErrorMessage(error, "Не удалось сохранить товар. Проверьте поля и попробуйте снова."));
      }
    });
  };

  const handleDeleteProduct = async (): Promise<void> => {
    if (!await confirmAction(`Удалить товар?\n${product.name}`, { preview: images[0]?.url ?? null })) {
      return;
    }

    startTransition(async () => {
      try {
        await adminProductApi.deleteById(product.id, getStoredAdminAccessToken());
        window.location.replace(ROUTES.ADMIN_PRODUCTS);
      } catch (error: unknown) {
        setErrorMessage(getAdminErrorMessage(error, "Не удалось удалить товар."));
      }
    });
  };

  const handleDeleteImage = async (image: AdminProductImageResponse) => {
    if (!canUpdate || isPending) return;
    const effect = images.length === 1
      ? "У товара не останется фотографий."
      : image.is_main ? "Следующее фото станет главным." : "Главное фото останется прежним.";
    if (!await confirmAction(`Удалить фото товара?\n${product.name}\n${effect}`, { preview: image.url })) return;
    startTransition(async () => {
      setErrorMessage(null);
      setSuccessMessage(null);
      try {
        const accessToken = getStoredAdminAccessToken();

        await adminProductApi.deleteImage(product.id, image.id, accessToken);
        setImages((currentImages) => normalizeImageSort(currentImages.filter((item) => item.id !== image.id)));
        setSuccessMessage("Изображение удалено.");

        if (image.file_id && canDeleteUpload) {
          try {
            await adminProductApi.deleteUpload(image.file_id, accessToken);
          } catch (reason: unknown) {
            if (reason instanceof AdminApiError && reason.status === 409) {
              setSuccessMessage("Изображение удалено. Файл сохранён, поскольку используется в других разделах.");
            } else if (!(reason instanceof AdminApiError && reason.status === 404)) {
              setErrorMessage(`Изображение удалено, но не удалось удалить файл #${image.file_id}: ${getAdminErrorMessage(reason, "Попробуйте удалить его в разделе файлов.")}`);
            }
          }
        }
      } catch (error: unknown) {
        setErrorMessage(getAdminErrorMessage(error, "Не удалось удалить изображение."));
      }
    });
  };

  const handleMoveImage = (imageId: number, direction: "up" | "down"): void => {
    const currentIndex = images.findIndex((image) => image.id === imageId);
    const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;

    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= images.length) {
      return;
    }

    const reorderedImages = [...images];
    const currentImage = reorderedImages[currentIndex];
    const targetImage = reorderedImages[targetIndex];

    if (!currentImage || !targetImage) {
      return;
    }

    reorderedImages[currentIndex] = targetImage;
    reorderedImages[targetIndex] = currentImage;
    const normalizedImages = normalizeImageSort(reorderedImages);

    startTransition(async () => {
      setErrorMessage(null);
      setSuccessMessage(null);
      try {
        const response = await adminProductApi.sortImages(
          product.id,
          {
            images: normalizedImages.map((image) => ({
              image_id: image.id,
              is_main: image.is_main ?? false,
              sort_order: image.sort_order,
            })),
          },
          getStoredAdminAccessToken(),
        );

        setImages(sortImages(response.items));
      } catch (error: unknown) {
        setErrorMessage(getAdminErrorMessage(error, "Не удалось отсортировать изображения."));
      }
    });
  };

  return (
    <form
      {...changes.bindings}
      className="shift-product space-y-5"
      onChange={event => {
        changes.bindings.onChange();
        if (validationError) setValidationError(validatePayload(buildUpdatePayload(new FormData(event.currentTarget))));
      }}
      onSubmit={changes.submit(handleSubmit)}
    >
      <section className="shift-list-head shift-product-head border-border bg-bg-primary rounded-lg border p-5 shadow-soft sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            {removed && (
              <p role="alert" tabIndex={-1} ref={removedAlert} className="mb-3 max-w-xl rounded-2xl bg-accent-light p-3 text-sm font-semibold text-accent-hover">
                Товар удалён. Сохранить изменения уже нельзя. Введённые данные останутся в форме до ухода со страницы.
              </p>
            )}
            <h1 className="text-2xl font-bold text-text-primary sm:text-3xl"><span className="lg:hidden">{product.name}</span><span className="hidden lg:inline">{canUpdate ? "Редактирование товара" : product.name}</span></h1>
            <p className="text-text-secondary mt-2">ID {product.id}{!canUpdate && !removed && " · Только просмотр"}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <StatusLabel label="Синхронизация 1С" value={formatSyncStatus(product.sync_status)} />
              <StatusLabel label="1C" value={product.external_1c_id ?? "-"} />
            </div>
          </div>
          <div className="shift-product-actions flex flex-wrap gap-2">
            <BackLink
              className="border-border hover:bg-bg-hover inline-flex h-11 items-center justify-center rounded-lg border px-4 text-sm font-bold transition"
              href={ROUTES.ADMIN_PRODUCTS}
            >
              К списку
            </BackLink>
            <a className="shift-stock-jump" href="#store-availability">
              <Store size={17} />
              Цены и остатки
            </a>
            {viewsButton}
            {canDelete ? <button
              className="border-border text-error hover:bg-red-50 inline-flex h-11 items-center justify-center gap-2 rounded-lg border px-4 text-sm font-bold transition disabled:cursor-wait disabled:opacity-65"
              type="button"
              disabled={!canUpdate || !isHydrated || isPending}
              onClick={handleDeleteProduct}
            >
              <Trash2 size={18} />
              Удалить
            </button> : null}
            {(canUpdate || removed) && <ReadySubmit check={form => !changes.changed || !validatePayload(buildUpdatePayload(new FormData(form)))}
              className={cn(
                "bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:cursor-wait disabled:opacity-65",
                isPending && "opacity-75",
              )}
              data-quick-save
              type="submit"
              disabled={!canUpdate || !isHydrated || (!changes.changed && !selectedFiles.length) || isPending}
            >
              <Save size={18} />
              {isPending ? "Сохраняем..." : "Сохранить"}
            </ReadySubmit>}
          </div>
        </div>

        {errorMessage || validationError ? (
          <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-error">{errorMessage ?? validationError}</p>
        ) : null}
        {successMessage && !removed ? (
          <p role="status" className="mt-5 rounded-lg bg-green-50 px-4 py-3 text-sm text-success">
            {successMessage}
          </p>
        ) : null}
      </section>

      <fieldset className="min-w-0 space-y-6" disabled={!canUpdate || !isHydrated || isPending}>
      <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <FormSection className="shift-product-part" title="Основное">
            <div className="grid gap-4 md:grid-cols-2">
              <FormField label="Название" required>
                <TextInput defaultValue={product.name} name="name" />
              </FormField>
              <FormField label="Категория">
                <select
                  className="border-border focus:border-accent-primary h-11 w-full rounded-lg border bg-bg-primary px-3 text-sm outline-none transition"
                  defaultValue={product.category_id ?? ""}
                  name="category_id"
                >
                  <option value="">Без категории</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Единица измерения" required>
                <UnitSelect unit={product.unit} />
              </FormField>
              <FormField label="Тип товара" required>
                <select
                  className="border-border focus:border-accent-primary h-11 w-full rounded-lg border bg-bg-primary px-3 text-sm outline-none transition"
                  defaultValue={product.product_type}
                  name="product_type"
                >
                  <option value="piece">Штучный</option>
                  <option value="weight">Весовой</option>
                </select>
              </FormField>
              <FormField label="Артикул">
                <TextInput defaultValue={product.sku ?? ""} name="sku" />
              </FormField>
              <FormField label="Штрихкод">
                <TextInput defaultValue={product.barcode ?? ""} name="barcode" />
              </FormField>
              <FormField label="Адрес страницы" required>
                <TextInput defaultValue={product.slug} name="slug" />
              </FormField>
            </div>
            <FormField label="Описание">
              <textarea
                className="border-border focus:border-accent-primary min-h-28 w-full rounded-lg border bg-transparent px-3 py-3 text-sm outline-none transition placeholder:text-text-muted"
                defaultValue={product.description ?? ""}
                name="description"
              />
            </FormField>
          </FormSection>

          <FormSection className="shift-product-part" title="Цена и остатки">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <FormField label="Цена, ₽" required>
                <TextInput defaultValue={product.price} inputMode="decimal" name="price" />
              </FormField>
              <FormField label="Цена до скидки, ₽">
                <TextInput defaultValue={product.old_price ?? ""} inputMode="decimal" name="old_price" placeholder="Без скидки" aria-describedby="product-price-hint" />
                <span className="shift-price-hint" id="product-price-hint">
                  Укажите сумму выше текущей цены или оставьте поле пустым.
                </span>
              </FormField>
              <FormField label="Шаг заказа" required>
                <TextInput defaultValue={product.quantity_step} inputMode="decimal" name="quantity_step" />
              </FormField>
              <FormField label="Минимум в заказе" required>
                <TextInput defaultValue={product.min_quantity} inputMode="decimal" name="min_quantity" />
              </FormField>
              <FormField label="Общий остаток товара">
                <input className="border-border h-11 w-full rounded-lg border bg-bg-secondary px-3 text-sm" value={`${Number(product.stock_quantity).toLocaleString("ru-RU")} ${product.unit}`} readOnly />
              </FormField>
              <FormField label="Порог пополнения" required>
                <TextInput
                  defaultValue={product.low_stock_threshold}
                  inputMode="decimal"
                  name="low_stock_threshold"
                />
              </FormField>
            </div>
          </FormSection>

          <FormSection className="shift-product-part" title="Состав и пищевая ценность">
            <FoodFields info={product.food_info ?? null} />
          </FormSection>


        </div>

        <div className="space-y-6">
          <FormSection className="shift-product-part" title="Статусы">
            <div className="space-y-4">
              <CheckboxField defaultChecked={product.is_active} label="Показывать в каталоге" name="is_active" />
              <CheckboxField
                defaultChecked={product.is_available}
                label="Продажа разрешена"
                name="is_available"
              />
              <p className="text-sm leading-5 text-text-secondary">Настройки действуют во всех магазинах на сайте и в приложении. Если остановить продажу, остатки сохранятся.</p>
            </div>
          </FormSection>

          <FormSection className="shift-product-part" title="Изображения">
            {canUpdate && <label className="border-border hover:bg-bg-hover flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed p-5 text-center transition">
              <ImagePlus className="text-accent-primary" size={28} />
              <span className="mt-3 text-sm font-bold text-text-primary">Добавить изображения</span>
              <input
                className="sr-only"
                multiple
                name="images"
                type="file"
                accept="image/*"
                onChange={handleFilesChange}
              />
            </label>}

            {selectedFiles.length > 0 ? (
              <div className="space-y-2">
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

            <div className="space-y-3">
              {images.length > 0 ? (
                images.map((image, index) => (
                  <div className="border-border rounded-lg border p-3" key={image.id}>
                    <div
                      className="h-36 rounded-lg bg-bg-secondary bg-contain bg-no-repeat bg-center"
                      style={{ backgroundImage: `url(${image.url})` }}
                    />
                    <div className="mt-3 flex items-center justify-between gap-3">
                      <span className="text-sm font-bold">
                        {image.is_main ? "Главное" : `Позиция ${index + 1}`}
                      </span>
                      {canUpdate && <div className="flex gap-2">
                        <IconButton
                          disabled={index === 0 || isPending}
                          label="Выше"
                          onClick={() => handleMoveImage(image.id, "up")}
                        >
                          <ArrowUp size={16} />
                        </IconButton>
                        <IconButton
                          disabled={index === images.length - 1 || isPending}
                          label="Ниже"
                          onClick={() => handleMoveImage(image.id, "down")}
                        >
                          <ArrowDown size={16} />
                        </IconButton>
                        <IconButton
                          disabled={isPending}
                          label="Удалить"
                          onClick={() => handleDeleteImage(image)}
                        >
                          <Trash2 size={16} />
                        </IconButton>
                      </div>}
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-text-secondary rounded-lg bg-bg-secondary p-4 text-sm">
                  Изображения не добавлены.
                </p>
              )}
            </div>
          </FormSection>
        </div>
      </section>
      </fieldset>
    </form>
  );
};

const StatusLabel = ({ label, value }: { label: string; value: string }) => {
  return (
    <span className="border-border bg-bg-secondary text-text-secondary rounded-lg border px-2 py-1">
      {label}: <span className="font-bold text-text-primary">{value}</span>
    </span>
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

const IconButton = ({
  children,
  disabled,
  label,
  onClick,
}: {
  children: React.ReactNode;
  disabled?: boolean;
  label: string;
  onClick: () => void;
}) => {
  return (
    <button
      className="border-border hover:bg-bg-hover inline-flex size-9 items-center justify-center rounded-lg border transition disabled:cursor-not-allowed disabled:opacity-45"
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
};

const buildUpdatePayload = (formData: FormData): AdminProductUpdateRequest => {
  const name = getRequiredString(formData, "name");
  const suffix = ` — купить с доставкой | ${STORE_SEO_TITLE}`;
  const metaTitle = name.slice(0, 255 - suffix.length) + suffix;
  const metaDescription = `Купить ${name} в интернет-магазине «${STORE_SEO_NAME}». Заказывайте продукты с доставкой на дом.`;
  const categoryId = Number(getOptionalString(formData, "category_id"));

  return {
    barcode: getOptionalString(formData, "barcode"),
    category_id: Number.isInteger(categoryId) && categoryId > 0 ? categoryId : null,
    description: getOptionalString(formData, "description"),
    food_info: readFoodInfo(formData),
    is_active: formData.get("is_active") === "true",
    is_available: formData.get("is_available") === "true",
    low_stock_threshold: getRequiredString(formData, "low_stock_threshold"),
    min_quantity: getRequiredString(formData, "min_quantity"),
    name: getRequiredString(formData, "name"),
    old_price: getOptionalString(formData, "old_price"),
    price: getRequiredString(formData, "price"),
    product_type: getRequiredString(formData, "product_type"),
    quantity_step: getRequiredString(formData, "quantity_step"),
    seo:
      metaTitle || metaDescription
        ? {
            meta_description: metaDescription,
            meta_title: metaTitle,
          }
        : null,
    sku: getOptionalString(formData, "sku"),
    slug: getRequiredString(formData, "slug"),
    unit: getRequiredString(formData, "unit"),
  };
};

const validatePayload = (payload: AdminProductUpdateRequest): string | null => {
  if (!payload.name || payload.name.length < 2) {
    return "Введите название товара.";
  }

  if (!payload.slug || payload.slug.length < 2) {
    return "Введите адрес страницы товара.";
  }

  if (!payload.price || !isPositiveNumber(payload.price)) {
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

const sortImages = (images: AdminProductImageResponse[]): AdminProductImageResponse[] => {
  return [...images].sort((firstImage, secondImage) => firstImage.sort_order - secondImage.sort_order);
};

const normalizeImageSort = (images: AdminProductImageResponse[]): AdminProductImageResponse[] => {
  return images.map((image, index) => ({
    ...image,
    is_main: index === 0,
    sort_order: index + 1,
  }));
};

const formatFileSize = (size: number): string => {
  if (size < 1024 * 1024) {
    return `${Math.max(Math.round(size / 1024), 1)} КБ`;
  }

  return `${(size / (1024 * 1024)).toFixed(1)} МБ`;
};
