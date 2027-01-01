"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { Pagination, useListPagination } from "@/shared/ui/pagination";
import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { guardNavigation } from "@/shared/lib/useUnsavedChanges";

import { useFormChanges, saveInTransition } from "@/shared/lib/useFormChanges";
import { FilePreview, fillSlug, numberProps } from "@/shared/ui/catalog-fields";
import { confirmAction } from "@/shared/ui/action-dialog";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  ArrowDown,
  ArrowUp,
  Edit,
  FolderTree,
  GripVertical,
  ImageOff,
  ImagePlus,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { CategoryThumbnail } from "@/entities/category";
import { adminCategoryApi } from "@/entities/admin-category";
import type {
  AdminCategoryDetailResponse,
  AdminCategoryListItemResponse,
  AdminCategoryPayload,
  AdminCategorySortPayload,
} from "@/entities/admin-category";
import { getStoredAdminAccessToken, getAdminErrorMessage } from "@/shared/api";
import { cn, STORE_SEO_TITLE } from "@/shared/config";

interface AdminCategoriesViewProps {
  initialCategories: AdminCategoryListItemResponse[];
  canDelete: boolean;
}

type DropPosition = "before" | "after" | "inside";
type DropTarget = { id: number | null; position: DropPosition };

const categoryFilters = [
  { key: "is_active", label: "Активность", yes: "Активные", no: "Неактивные" },
  { key: "has_products", label: "Товары", yes: "С товарами", no: "Без товаров" },
  { key: "has_image", label: "Фото", yes: "С фото", no: "Без фото" },
] as const;

interface FormFieldProps {
  children: React.ReactNode;
  label: string;
  required?: boolean;
}

export const AdminCategoriesView = ({ initialCategories, canDelete }: AdminCategoriesViewProps) => {
  const [categories, setCategories] = useState<AdminCategoryListItemResponse[]>(
    sortCategories(initialCategories),
  );
  const [editingCategory, setEditingCategory] = useState<AdminCategoryDetailResponse | null>(null);
  const [newCategoryKey, setNewCategoryKey] = useState(0);
  const [focusRequest, setFocusRequest] = useState(0);
  const [draggedCategoryId, setDraggedCategoryId] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [selectedImage, setSelectedImage] = useState<{ file: File; id?: number } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [formErrorMessage, setFormErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const { page: requestedPage, setPage, limit, changeLimit, searchParams } = useListPagination();
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const search = query.trim().toLowerCase().replaceAll("ё", "е");
  const filters = categoryFilters.map(filter => ({
    ...filter, value: searchParams.get(filter.key) ?? "",
  }));
  const filtering = !!search || filters.some(filter => filter.value);
  const tree = useMemo(() => categoryRows(categories), [categories]);
  const rows = tree.filter(({ category }) => {
    if (search && !`${category.name} ${category.slug}`.toLowerCase().replaceAll("ё", "е").includes(search)) return false;
    const values = {
      is_active: category.is_active,
      has_products: category.products_count > 0,
      has_image: !!category.image_url?.trim(),
    };
    return filters.every(({ key, value }) => !value || String(values[key]) === value);
  });
  const pages = Math.ceil(rows.length / limit);
  const page = Math.min(requestedPage, Math.max(1, pages));
  const formKey = editingCategory
    ? `${editingCategory.id}-${editingCategory.parent_id}-${editingCategory.sort_order}`
    : `new-${newCategoryKey}`;
  const changes = useFormChanges(formKey, !!selectedImage);
  const formRef = changes.bindings.ref;
  const editingDraft = !!editingCategory && (changes.changed || !!selectedImage);
  const sortDisabled = isPending || editingDraft || filtering;

  const refresh = useRef<AbortController | null>(null);
  useEffect(() => {
    setCategories(sortCategories(initialCategories));
    return () => refresh.current?.abort();
  }, [initialCategories]);

  useLiveReload("catalog", async () => {
    refresh.current?.abort();
    const controller = new AbortController();
    refresh.current = controller;
    const warning = "Не удалось обновить список категорий. Проверьте его перед сохранением.";
    try {
      const items = await adminCategoryApi.getAll(getStoredAdminAccessToken(), controller.signal);
      if (controller.signal.aborted) return;
      // Don't overwrite a more recent local save or the editor draft.
      setCategories(current => current === categories ? sortCategories(items) : current);
      setErrorMessage(message => message === warning ? null : message);
    } catch {
      if (!controller.signal.aborted) setErrorMessage(message => message ?? warning);
    }
  });

  useEffect(() => {
    if (!focusRequest) return;
    const form = formRef.current;
    const name = form?.querySelector<HTMLInputElement>('input[name="name"]');
    if (!form || !name) return;
    name.focus({ preventScroll: true });
    const reveal = () => form.scrollIntoView({ block: "start", behavior: "instant" });
    reveal();
    const viewport = window.visualViewport;
    if (!viewport) return;
    const onResize = () => {
      if (document.activeElement !== name) return;
      const bounds = name.getBoundingClientRect();
      if (bounds.top < viewport.offsetTop || bounds.bottom > viewport.offsetTop + viewport.height) reveal();
    };
    viewport.addEventListener("resize", onResize);
    return () => viewport.removeEventListener("resize", onResize);
  }, [focusRequest, formRef]);

  const handleEdit = (categoryId: number): void => {
    if (categoryId === editingCategory?.id) {
      setFocusRequest(value => value + 1);
      return;
    }
    guardNavigation(() => loadCategory(categoryId));
  };

  const loadCategory = (categoryId: number): void => {
    startTransition(async () => {
      try {
        const category = await adminCategoryApi.getById(categoryId, getStoredAdminAccessToken());
        setEditingCategory(category);
        setSuccessMessage(null);
        setFocusRequest(value => value + 1);
        setSelectedImage(null);
        setErrorMessage(null);
        setFormErrorMessage(null);
      } catch (err: unknown) {
        setErrorMessage(getAdminErrorMessage(err, "Не удалось загрузить категорию."));
      }
    });
  };

  const handleNew = (): void => guardNavigation(() => {
    setNewCategoryKey(key => key + 1);
    setFocusRequest(value => value + 1);
    setEditingCategory(null);
    setSelectedImage(null);
    setErrorMessage(null);
    setFormErrorMessage(null);
    setSuccessMessage(null);
  });

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setFormErrorMessage(null);
    const payload = buildPayload(new FormData(event.currentTarget));
    const validationMessage = validatePayload(payload, editingCategory, categories);

    if (validationMessage) {
      setFormErrorMessage(validationMessage);
      setSuccessMessage(null);
      return;
    }

    return saveInTransition(startTransition, async () => {
      try {
        const accessToken = getStoredAdminAccessToken();
        if (selectedImage) {
          let imageId = selectedImage.id;
          if (imageId === undefined) {
            const image = await adminCategoryApi.uploadImage(
              { entity_type: "category", file: selectedImage.file },
              accessToken,
            );
            imageId = image.id;
            setSelectedImage({ file: selectedImage.file, id: image.id });
          }
          payload.image_id = imageId;
        }
        const savedCategory = editingCategory
          ? await adminCategoryApi.update(editingCategory.id, payload, accessToken)
          : await adminCategoryApi.create(payload, accessToken);

        setCategories((currentCategories) => upsertListCategory(currentCategories, savedCategory));
        setEditingCategory(savedCategory);
        setSelectedImage(null);
        if (!editingCategory) {
          setSuccessMessage(savedCategory.slug !== payload.slug
            ? "Категория создана. Адрес страницы изменён на «" + savedCategory.slug + "»."
            : "Категория создана.");
          setFocusRequest(value => value + 1);
        } else {
          setSuccessMessage(null);
        }
        setErrorMessage(null);
        setFormErrorMessage(null);
        return true;
      } catch (err: unknown) {
        setFormErrorMessage(getAdminErrorMessage(err, "Не удалось сохранить категорию. Проверьте поля и попробуйте снова."));
        setSuccessMessage(null);
      }
    });
  };

  const handleDelete = async (target: Pick<AdminCategoryListItemResponse, "id" | "name">) => {
    if (!canDelete || isPending || !await confirmAction(`Удалить категорию «${target.name}»?`)) return;
    startTransition(async () => {
      try {
        setErrorMessage(null);
        setSuccessMessage(null);
        await adminCategoryApi.deleteById(target.id, getStoredAdminAccessToken());
        setCategories((items) => items.filter((item) => item.id !== target.id));
        if (editingCategory?.id === target.id) {
          setEditingCategory(null);
          setSelectedImage(null);
          setFormErrorMessage(null);
          setNewCategoryKey((value) => value + 1);
        }
        setSuccessMessage("Категория удалена.");
      } catch (err: unknown) {
        const message = getAdminErrorMessage(err, "Не удалось удалить категорию.");
        if (editingCategory?.id === target.id) setFormErrorMessage(message);
        else setErrorMessage(message);
      }
    });
  };

  const handleDeleteImage = async () => {
    if (!editingCategory?.image?.id || isPending) return;
    if (!await confirmAction(`Удалить фото категории?\n${editingCategory.name}`, {
      preview: editingCategory.image_url ?? editingCategory.image.url,
    })) return;

    startTransition(async () => {
      setSuccessMessage(null);
      setFormErrorMessage(null);
      try {
        const accessToken = getStoredAdminAccessToken();
        await adminCategoryApi.update(editingCategory.id, { image_id: null }, accessToken);
        await adminCategoryApi
          .deleteUpload(editingCategory.image?.id ?? 0, accessToken)
          .catch(() => undefined);
        const updatedCategory = { ...editingCategory, image: null, image_url: null };

        setEditingCategory(updatedCategory);
        setCategories((currentCategories) =>
          upsertListCategory(currentCategories, updatedCategory),
        );
        setSuccessMessage("Фотография категории удалена.");
      } catch (err: unknown) {
        setFormErrorMessage(getAdminErrorMessage(err, "Не удалось удалить изображение."));
      }
    });
  };

  const clearDrag = () => {
    setDraggedCategoryId(null);
    setDropTarget(null);
  };

  const handleDrop = (target: DropTarget) => {
    clearDrag();
    if (draggedCategoryId !== null) moveCategory(draggedCategoryId, target);
  };

  const handleMoveWithinParent = (id: number, direction: "up" | "down") => {
    const row = rows.find(item => item.category.id === id);
    const target = direction === "up" ? row?.previous : row?.next;
    if (target) moveCategory(id, { id: target.id, position: direction === "up" ? "before" : "after" });
  };

  const moveCategory = (id: number, target: DropTarget) => {
    if (sortDisabled || id === target.id) return;
    if (target.id !== null && isDescendant(categories, id, target.id)) {
      setErrorMessage("Нельзя перенести категорию внутрь собственной ветки.");
      return;
    }
    const updated = reorderCategories(categories, id, target);
    if (!updated) return;
    setErrorMessage(null);
    setFormErrorMessage(null);
    setSuccessMessage(null);

    startTransition(async () => {
      try {
        await adminCategoryApi.sort(
          toSortPayload(updated),
          getStoredAdminAccessToken(),
        );
        setCategories(sortCategories(updated));
        if (editingCategory) {
          const item = updated.find(category => category.id === editingCategory.id);
          if (item) setEditingCategory({ ...editingCategory, parent_id: item.parent_id ?? null, sort_order: item.sort_order });
        }
        const index = categoryRows(updated).findIndex(row => row.category.id === id);
        if (index >= 0 && Math.floor(index / limit) + 1 !== page) setPage(Math.floor(index / limit) + 1);
      } catch (err: unknown) {
        setErrorMessage(getAdminErrorMessage(err, "Не удалось сохранить порядок категорий."));
      }
    });
  };

  return (
    <div className="space-y-6">
      <section>
        <div className="shift-list-head flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Категории</h1>
            <p className={filtering ? "text-text-secondary mt-2" : "text-text-secondary mt-2 hidden lg:block"}>
              {filtering
                ? "Сбросьте фильтры, чтобы изменить порядок или вложенность категорий."
                : "Перетащите строку для сортировки или на «Вложить» для создания подкатегории."}
            </p>
          </div>
          <button
            className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition"
            type="button"
            onClick={handleNew}
          >
            <Plus size={18} />
            Новая категория
          </button>
        </div>
        {errorMessage ? (
          <p className="text-error mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm" role="alert">{errorMessage}</p>
        ) : null}
        {successMessage && !editingCategory ? (
          <p role="status" className="text-success mt-5 rounded-lg bg-green-50 px-4 py-3 text-sm">
            {successMessage}
          </p>
        ) : null}
      </section>

      <section className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_420px]">
        <section className="@container border-border bg-bg-primary shadow-soft min-w-0 self-start rounded-lg border p-3 sm:p-5">
          <div className="mb-4 flex min-h-10 items-center justify-between gap-2">
            <h2 className={cn("text-text-primary text-lg font-bold @lg:text-xl", draggedCategoryId !== null && "@max-lg:sr-only")}>
              Список категорий <span className="text-text-muted ml-1 text-sm" aria-live="polite">
                {filtering ? `${rows.length} из ${categories.length}` : categories.length}
              </span>
            </h2>
            {(filtering || query) && (
              <button
                type="button"
                className="text-accent-primary hover:bg-bg-hover inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold"
                onClick={() => {
                  setQuery("");
                  setPage(1, { q: "", is_active: "", has_products: "", has_image: "" });
                }}
              >
                <RotateCcw size={15} /> Сбросить<span className="@max-lg:sr-only">фильтры</span>
              </button>
            )}
            {draggedCategoryId !== null && (
              <div
                className={cn("flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm font-bold",
                  dropTarget?.id === null ? "border-emerald-600 bg-emerald-50" : "border-slate-300 text-slate-600")}
                onDragEnter={event => event.preventDefault()}
                onDragOver={event => {
                  event.preventDefault();
                  setDropTarget({ id: null, position: "inside" });
                }}
                onDrop={event => {
                  event.preventDefault();
                  handleDrop({ id: null, position: "inside" });
                }}
              >
                <FolderTree size={16} /> На верхний уровень
              </div>
            )}
          </div>
          <div className="mb-5 grid gap-3 @sm:grid-cols-2 @3xl:grid-cols-[2fr_1fr_1fr_1fr]">
            <label className="min-w-0">
              <span className="mb-2 block text-sm font-bold">Поиск</span>
              <span className="border-border focus-within:border-accent-primary flex h-11 items-center gap-2 rounded-lg border px-3">
                <Search size={18} className="text-text-muted shrink-0" />
                <input
                  type="search"
                  name="q"
                  value={query}
                  placeholder="Название или адрес страницы"
                  className="placeholder:text-text-muted min-w-0 flex-1 text-sm outline-none"
                  onChange={event => {
                    setQuery(event.target.value);
                    setPage(1, { q: event.target.value });
                  }}
                />
              </span>
            </label>
            <details className="shift-refine @3xl:col-span-3">
              <summary className="cursor-pointer py-3 text-sm font-semibold text-accent-primary">
                Фильтры · {filters.filter(filter => filter.value).length}
              </summary>
              <div className="grid gap-3 @3xl:grid-cols-3">
            {filters.map(({ key, label, yes, no, value }) => (
              <label key={key} className="min-w-0">
                <span className="mb-2 block text-sm font-bold">{label}</span>
                <select
                  name={key}
                  value={value}
                  className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm outline-none"
                  onChange={event => setPage(1, { [key]: event.target.value })}
                >
                  <option value="">Все</option>
                  <option value="true">{yes}</option>
                  <option value="false">{no}</option>
                </select>
              </label>
            ))}
              </div>
            </details>
          </div>
          {editingDraft && <p className="text-text-secondary mb-3 text-sm">Сохраните изменения категории перед сортировкой.</p>}
          {rows.length ? (
            <table className="w-full table-fixed border-collapse text-left text-sm @max-xl:block" aria-label="Список категорий">
              <thead className="bg-bg-secondary text-text-muted text-xs uppercase @max-xl:sr-only">
                <tr>
                  <th className="w-20"><span className="sr-only">Перенос и фото</span></th>
                  <th className="px-2 py-3">Название</th>
                  <th className="hidden w-[22%] px-2 @5xl:table-cell">Адрес страницы</th>
                  <th className="w-20 text-center">Товары</th>
                  <th className="w-24 text-center">Статус</th>
                  <th className="w-44"><span className="sr-only">Действия</span></th>
                </tr>
              </thead>
              <tbody className="@max-xl:block" onDragLeave={event => {
                if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDropTarget(null);
              }}>
                {rows.slice((page - 1) * limit, page * limit).map(({ category, depth, previous, next }) => (
                  <CategoryRow
                    key={category.id}
                    category={category}
                    depth={depth}
                    selected={editingCategory?.id === category.id}
                    canMoveUp={!!previous && !sortDisabled}
                    canMoveDown={!!next && !sortDisabled}
                    draggable={!sortDisabled}
                    draggedId={draggedCategoryId}
                    position={dropTarget?.id === category.id ? dropTarget.position : undefined}
                    onDragStart={setDraggedCategoryId}
                    onDragEnd={clearDrag}
                    onDragOver={setDropTarget}
                    onDrop={handleDrop}
                    onEdit={handleEdit}
                    onDelete={canDelete ? handleDelete : undefined}
                    isPending={isPending}
                    onMoveWithinParent={handleMoveWithinParent}
                  />
                ))}
              </tbody>
            </table>
          ) : <p className="text-text-secondary text-sm">Категории не найдены.</p>}
          <Pagination className="mt-4 justify-end" page={page} pages={pages} limit={limit}
            onLimitChange={changeLimit} onPageChange={setPage} keepPosition />
        </section>

        <CategoryForm
          key={formKey}
          changes={changes}
          categories={categories}
          editingCategory={editingCategory}
          errorMessage={formErrorMessage}
          notice={editingCategory && !changes.changed ? successMessage : null}
          isPending={isPending}
          selectedImage={selectedImage?.file ?? null}
          onDelete={canDelete && editingCategory ? () => handleDelete(editingCategory) : undefined}
          onDeleteImage={handleDeleteImage}
          onImageChange={file => setSelectedImage(file ? { file } : null)}
          onRevalidate={form => setFormErrorMessage(validatePayload(buildPayload(new FormData(form)), editingCategory, categories))}
          onSubmit={handleSubmit}
        />
      </section>
    </div>
  );
};

interface CategoryRowProps {
  category: AdminCategoryListItemResponse;
  depth: number;
  selected: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  draggable: boolean;
  draggedId: number | null;
  position: DropPosition | undefined;
  onDragStart: (id: number) => void;
  onDragEnd: () => void;
  onDragOver: (target: DropTarget) => void;
  onDrop: (target: DropTarget) => void;
  onEdit: (id: number) => void;
  onDelete: ((category: AdminCategoryListItemResponse) => void) | undefined;
  isPending: boolean;
  onMoveWithinParent: (id: number, direction: "up" | "down") => void;
}

function CategoryRow({
  category, depth, selected, canMoveUp, canMoveDown, draggable, draggedId, position,
  onDragStart, onDragEnd, onDragOver, onDrop, onEdit, onDelete, isPending, onMoveWithinParent,
}: CategoryRowProps) {
  const { id, name } = category;
  const dragging = draggedId !== null && draggedId !== id;
  const getTarget = (event: React.DragEvent<HTMLTableRowElement>): DropTarget => {
    if ((event.target as Element).closest("[data-nest]")) return { id, position: "inside" };
    const rect = event.currentTarget.getBoundingClientRect();
    return { id, position: event.clientY < rect.top + rect.height / 2 ? "before" : "after" };
  };

  const markTarget = (event: React.DragEvent<HTMLTableRowElement>) => {
    if (!dragging) return;
    event.preventDefault();
    const target = getTarget(event);
    if (position !== target.position) onDragOver(target);
  };

  return (
    <tr
      draggable={draggable}
      className={cn(
        "border-border border-t @max-xl:grid @max-xl:grid-cols-[4.5rem_1fr_auto] @max-xl:items-center @max-xl:gap-y-2 @max-xl:py-3",
        selected ? "bg-emerald-50" : "hover:bg-slate-50",
        draggedId === id && "opacity-40",
        dragging && "[&_td>*]:pointer-events-none",
        position === "before" && "shadow-[inset_0_2px_0_#059669]",
        position === "after" && "shadow-[inset_0_-2px_0_#059669]",
        position === "inside" && "bg-emerald-100",
      )}
      onDragStart={event => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", name);
        onDragStart(id);
      }}
      onDragEnd={onDragEnd}
      onDragEnter={markTarget}
      onDragOver={markTarget}
      onDrop={event => {
        event.preventDefault();
        if (dragging) onDrop(getTarget(event));
      }}
    >
      <td className="@max-xl:row-span-2 @xl:py-3">
        <div className={cn("flex items-center gap-1 @xl:gap-2 @xl:pl-1", draggable && "cursor-grab active:cursor-grabbing")}>
          <GripVertical size={18} className="text-text-muted shrink-0" />
          <span className="pointer-events-none grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg @xl:size-12">
            <CategoryThumbnail src={category.image_url} size={48} fit="contain">
              <ImageOff className="text-text-muted" size={18} role="img" aria-label="Нет фото" />
            </CategoryThumbnail>
          </span>
        </div>
      </td>
      <td className="min-w-0 px-2 @max-xl:col-span-2" style={{ paddingLeft: 8 + Math.min(depth, 4) * 14 }}>
        <button type="button" disabled={isPending} onClick={() => onEdit(id)}
          className="hover:text-accent-primary block w-full text-left font-bold [overflow-wrap:anywhere]">
          {depth > 0 && <span className="text-text-muted mr-1" aria-hidden>↳</span>}{name}
        </button>
        <span className="text-text-muted block text-xs [overflow-wrap:anywhere] @5xl:hidden">{category.slug}</span>
      </td>
      <td className="text-text-secondary hidden px-2 [overflow-wrap:anywhere] @5xl:table-cell">{category.slug}</td>
      <td className="px-2 tabular-nums @xl:text-center">
        <span className="text-text-secondary text-xs @xl:hidden">Товары </span>{category.products_count}
      </td>
      <td className="@xl:text-center">
        <span className={cn("rounded-lg px-2 py-1 text-xs font-bold",
          category.is_active ? "text-success bg-green-50" : "text-error bg-red-50")}>
          {category.is_active ? "Активна" : "Неактивна"}
        </span>
      </td>
      <td data-nest={dragging || undefined} className="@max-xl:col-span-3 @xl:pr-2">
        {dragging ? (
          <div className={cn("flex h-9 items-center justify-center gap-2 rounded-lg border border-dashed text-xs font-semibold",
            position === "inside" ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-300 text-slate-600")}>
            <FolderTree size={16} /> Вложить
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2 @xl:gap-1">
            <IconButton disabled={!canMoveUp} label={`Выше — ${name}`} onClick={() => onMoveWithinParent(id, "up")}>
              <ArrowUp size={16} />
            </IconButton>
            <IconButton disabled={!canMoveDown} label={`Ниже — ${name}`} onClick={() => onMoveWithinParent(id, "down")}>
              <ArrowDown size={16} />
            </IconButton>
            <IconButton disabled={isPending} label={`Редактировать ${name}`} onClick={() => onEdit(id)}>
              <Edit size={17} />
            </IconButton>
            {onDelete && (
              <button type="button" disabled={isPending} onClick={() => onDelete(category)}
                aria-label={`Удалить категорию ${name}`}
                className="border-border text-error inline-flex size-9 items-center justify-center rounded-lg border transition hover:bg-red-50 disabled:opacity-50">
                <Trash2 size={17} />
              </button>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}

interface CategoryFormProps {
  changes: ReturnType<typeof useFormChanges>;
  categories: AdminCategoryListItemResponse[];
  editingCategory: AdminCategoryDetailResponse | null;
  errorMessage: string | null;
  notice: string | null;
  isPending: boolean;
  selectedImage: File | null;
  onDelete: (() => void) | undefined;
  onDeleteImage: () => void;
  onImageChange: (file: File | null) => void;
  onRevalidate: (form: HTMLFormElement) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => Promise<boolean | void> | void;
}

const CategoryForm = ({
  changes,
  categories,
  editingCategory,
  errorMessage,
  notice,
  isPending,
  selectedImage,
  onDelete,
  onDeleteImage,
  onImageChange,
  onRevalidate,
  onSubmit,
}: CategoryFormProps) => {
  const errorRef = useRef<HTMLParagraphElement>(null);
  const imageLabel = editingCategory?.image_url ? "Заменить изображение" : "Загрузить изображение";

  useEffect(() => {
    if (errorMessage) {
      errorRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [errorMessage]);

  return (
    <form
      key={editingCategory?.id ?? "new-category"}
      {...changes.bindings}
      className="border-border bg-bg-primary shadow-soft h-fit min-w-0 scroll-mt-24 rounded-lg border p-5 sm:p-6"
      onChange={event => {
        changes.bindings.onChange();
        if (errorMessage) onRevalidate(event.currentTarget);
      }}
      onSubmit={changes.submit(onSubmit)}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-text-primary text-xl font-bold">
            {editingCategory ? "Редактирование" : "Создание"}
          </h2>
          <p className="text-text-secondary mt-1 text-sm">
            {editingCategory ? `ID ${editingCategory.id}` : "Новая категория"}
          </p>
        </div>
        {editingCategory && onDelete ? (
          <button
            className="border-border text-error inline-flex size-10 items-center justify-center rounded-lg border transition hover:bg-red-50"
            type="button"
            disabled={isPending}
            onClick={onDelete}
            aria-label="Удалить категорию"
          >
            <Trash2 size={17} />
          </button>
        ) : null}
      </div>

      <div className="mt-5 space-y-4">
        <FormField label="Название" required>
          <TextInput onChange={editingCategory ? undefined : fillSlug} defaultValue={editingCategory?.name ?? ""} name="name" required maxLength={255} />
        </FormField>
        {notice && <p role="status" className="text-success rounded-lg bg-green-50 px-3 py-2 text-sm [overflow-wrap:anywhere]">{notice}</p>}
        <FormField label="Адрес страницы" required>
          <TextInput defaultValue={editingCategory?.slug ?? ""} name="slug" maxLength={200} />
        </FormField>
        <FormField label="Родительская категория">
          <select
            className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
            defaultValue={editingCategory?.parent_id ?? ""}
            name="parent_id"
          >
            <option value="">Без родителя (верхний уровень)</option>
            {categories
              .filter((category) => category.id !== editingCategory?.id)
              .map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
          </select>
        </FormField>
        <FormField label="Порядок сортировки" required>
          <TextInput
            defaultValue={String(editingCategory?.sort_order ?? categories.length)}
            inputMode="numeric"
            data-validate-on-submit="true"
            name="sort_order"
          />
        </FormField>
        <FormField label="Описание">
          <textarea
            className="border-border focus:border-accent-primary placeholder:text-text-muted min-h-24 w-full rounded-lg border bg-transparent px-3 py-3 text-sm transition outline-none"
            defaultValue={editingCategory?.description ?? ""}
            name="description"
          />
        </FormField>
        <div className="bg-bg-secondary rounded-lg px-4 py-3">
          <label className="flex items-center justify-between gap-4">
            <span className="font-bold">Активность</span>
            <input
              className="size-5 rounded accent-[var(--color-accent-primary)]"
              defaultChecked={editingCategory?.is_active ?? true}
              name="is_active"
              type="checkbox"
              value="true"
            />
          </label>
        </div>
        <div>
          <span className="mb-2 block text-sm font-bold">Изображение</span>
          {!selectedImage && editingCategory?.image_url ? (
            <div className="mb-3">
              <div
                className="bg-bg-secondary h-36 rounded-lg bg-contain bg-no-repeat bg-center"
                style={{ backgroundImage: `url(${editingCategory.image_url})` }}
              />
              <button
                className="text-text-secondary hover:text-error mt-2 inline-flex items-center gap-2 text-sm font-bold transition"
                type="button"
                disabled={isPending}
                onClick={onDeleteImage}
              >
                <X size={16} />
                Удалить изображение
              </button>
            </div>
          ) : null}
          <label className="border-border hover:bg-bg-hover flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed p-4 text-center transition">
            <ImagePlus className="text-accent-primary" size={24} />
            <span className="mt-2 text-sm font-bold">
              {selectedImage ? <FilePreview file={selectedImage} /> : imageLabel}
            </span>
            <input
              className="sr-only"
              type="file"
              accept="image/*"
              disabled={isPending}
              onChange={(event) => onImageChange(event.target.files?.[0] ?? null)}
            />
          </label>
        </div>
      </div>

      {errorMessage ? (
        <p className="text-error mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm" ref={errorRef} role="alert">{errorMessage}</p>
      ) : null}

      <ReadySubmit check={form => !validatePayload(buildPayload(new FormData(form)), editingCategory, categories)}
        className="bg-accent-primary text-accent-contrast hover:bg-accent-hover mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition disabled:cursor-wait disabled:opacity-65"
        type="submit"
        disabled={(!!editingCategory && !changes.changed && !selectedImage) || isPending}
      >
        <Save size={18} />
        {isPending ? "Сохраняем..." : "Сохранить"}
      </ReadySubmit>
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
        "border-border focus:border-accent-primary placeholder:text-text-muted h-11 w-full rounded-lg border bg-transparent px-3 text-sm transition outline-none",
        className,
      )}
      type={type}
      {...props}
      {...(props.name === "slug" ? numberProps("slug") : {})}
    />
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

const buildPayload = (formData: FormData): AdminCategoryPayload => {
  const parentId = Number(getOptionalString(formData, "parent_id"));
  const sortOrder = getRequiredString(formData, "sort_order");
  const suffix = ` с доставкой — ${STORE_SEO_TITLE}`;
  const metaTitle = getRequiredString(formData, "name").slice(0, 255 - suffix.length) + suffix;
  const metaDescription = getOptionalString(formData, "description")?.slice(0, 500) ?? null;

  const payload: AdminCategoryPayload = {
    description: getOptionalString(formData, "description"),
    is_active: formData.get("is_active") === "true",
    name: getRequiredString(formData, "name"),
    parent_id: Number.isInteger(parentId) && parentId > 0 ? parentId : null,
    slug: getRequiredString(formData, "slug"),
    sort_order: /^\d+$/.test(sortOrder) ? Number(sortOrder) : Number.NaN,
  };

  payload.seo = {
    meta_description: metaDescription,
    meta_title: metaTitle,
  };

  return payload;
};

const validatePayload = (
  payload: AdminCategoryPayload,
  editing: AdminCategoryDetailResponse | null,
  categories: AdminCategoryListItemResponse[],
): string | null => {
  if (payload.name.length < 1) {
    return "Введите название категории.";
  }

  if (payload.slug.length < 2) {
    return "Введите адрес страницы категории.";
  }

  if (editing && categories.some(item => item.id !== editing.id && item.slug === payload.slug.toLowerCase())) {
    return "Этот адрес страницы уже занят другой категорией.";
  }

  if (!Number.isInteger(payload.sort_order) || payload.sort_order < 0 || payload.sort_order > 2147483647) {
    return "Порядок сортировки должен быть целым числом от 0 до 2147483647.";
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

const upsertListCategory = (
  categories: AdminCategoryListItemResponse[],
  detail: AdminCategoryDetailResponse,
): AdminCategoryListItemResponse[] => {
  const nextCategory: AdminCategoryListItemResponse = {
    created_at: detail.created_at ?? new Date().toISOString(),
    id: detail.id,
    image_url: detail.image_url ?? detail.image?.url ?? null,
    is_active: detail.is_active,
    is_deleted: false,
    name: detail.name,
    parent_id: detail.parent_id ?? null,
    products_count: detail.products_count ?? 0,
    slug: detail.slug,
    sort_order: detail.sort_order,
  };
  const exists = categories.some((category) => category.id === detail.id);

  return sortCategories(
    exists
      ? categories.map((category) => (category.id === detail.id ? nextCategory : category))
      : [...categories, nextCategory],
  );
};

function categoryRows(categories: AdminCategoryListItemResponse[]) {
  const ids = new Set(categories.map(item => item.id));
  const groups = new Map<number | null, AdminCategoryListItemResponse[]>();
  for (const item of sortCategories(categories)) {
    const parent = item.parent_id && ids.has(item.parent_id) ? item.parent_id : null;
    const siblings = groups.get(parent);
    if (siblings) siblings.push(item);
    else groups.set(parent, [item]);
  }

  const rows: Array<{
    category: AdminCategoryListItemResponse;
    depth: number;
    previous: AdminCategoryListItemResponse | undefined;
    next: AdminCategoryListItemResponse | undefined;
  }> = [];
  function visit(parent: number | null, depth: number) {
    groups.get(parent)?.forEach((category, i, siblings) => {
      rows.push({ category, depth, previous: siblings[i - 1], next: siblings[i + 1] });
      visit(category.id, depth + 1);
    });
  }
  visit(null, 0);
  return rows;
}

const sortCategories = <TCategory extends { sort_order: number; name: string }>(
  categories: TCategory[],
): TCategory[] => {
  return [...categories].sort((firstCategory, secondCategory) => {
    if (firstCategory.sort_order !== secondCategory.sort_order) {
      return firstCategory.sort_order - secondCategory.sort_order;
    }

    return firstCategory.name.localeCompare(secondCategory.name, "ru");
  });
};

function reorderCategories(categories: AdminCategoryListItemResponse[], id: number, target: DropTarget) {
  const item = categories.find(category => category.id === id);
  const anchor = categories.find(category => category.id === target.id);
  if (!item || (target.id !== null && !anchor)) return null;

  const oldParent = item.parent_id ?? null;
  const parent = target.position === "inside" ? target.id : anchor?.parent_id ?? null;
  const siblings = (parentId: number | null) => sortCategories(
    categories.filter(category => (category.parent_id ?? null) === parentId && category.id !== id),
  );
  const destination = siblings(parent);
  const index = target.position === "inside" ? destination.length
    : destination.findIndex(category => category.id === target.id) + (target.position === "after" ? 1 : 0);
  destination.splice(index, 0, { ...item, parent_id: parent });

  const moved = new Map<number, AdminCategoryListItemResponse>();
  const renumber = (items: AdminCategoryListItemResponse[]) => {
    items.forEach((category, sort_order) => moved.set(category.id, { ...category, sort_order }));
  };
  if (oldParent !== parent) renumber(siblings(oldParent));
  renumber(destination);
  const updated = categories.map(category => moved.get(category.id) ?? category);
  return updated.some((category, i) => category.sort_order !== categories[i]?.sort_order ||
    (category.parent_id ?? null) !== (categories[i]?.parent_id ?? null)) ? updated : null;
}

const toSortPayload = (categories: AdminCategoryListItemResponse[]): AdminCategorySortPayload => {
  return {
    items: categories.map((category) => ({
      category_id: category.id,
      parent_id: category.parent_id ?? null,
      sort_order: category.sort_order,
    })),
  };
};

const isDescendant = (
  categories: AdminCategoryListItemResponse[],
  parentId: number,
  childId: number,
): boolean => {
  const child = categories.find((category) => category.id === childId);

  if (!child?.parent_id) {
    return false;
  }

  if (child.parent_id === parentId) {
    return true;
  }

  return isDescendant(categories, parentId, child.parent_id);
};
