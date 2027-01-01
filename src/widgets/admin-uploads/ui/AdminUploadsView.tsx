"use client";

import { storefrontOrigin } from "@/shared/config/adminApp";
import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useTransition,
  type ChangeEvent,
  type FormEvent,
} from "react";
import Image from "next/image";
import { Copy, FileImage, Trash2, Upload, X } from "lucide-react";
import {
  adminUploadApi,
  type AdminUploadEntityType,
  type AdminUploadFileResponse,
  type AdminUploadListResponse,
} from "@/entities/admin-upload";
import { AdminApiError, getStoredAdminAccessToken, getAdminErrorMessage } from "@/shared/api";
import { useIsHydrated } from "@/shared/lib/hooks";
import { confirmAction } from "@/shared/ui/action-dialog";
import { Pagination, useListPagination, useListRequest } from "@/shared/ui/pagination";

const entityTypeOptions: Array<{ label: string; value: AdminUploadEntityType }> = [
  { label: "Товар", value: "product" },
  { label: "Категория", value: "category" },
  { label: "Баннер", value: "banner" },
  { label: "Пункт самовывоза", value: "pickup_point" },
  { label: "Другое", value: "other" },
];

function checkUpload(file: File) {
  if (file.type === "video/mp4" && file.name.toLowerCase().endsWith(".mp4")) {
    return file.size > 0 && file.size <= 20 * 1024 * 1024
      ? null : "Выберите непустое видео MP4 до 20 МБ.";
  }
  if (["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    return file.size > 0 && file.size <= 5 * 1024 * 1024
      ? null : "Выберите непустое изображение до 5 МБ.";
  }
  return "Можно загрузить только изображение JPEG, PNG, WebP или видео MP4.";
}

export const AdminUploadsView = ({ canDelete, initialData }: { canDelete: boolean; initialData: AdminUploadListResponse | null }) => {
  const isHydrated = useIsHydrated();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [currentFile, setCurrentFile] = useState<
    (AdminUploadFileResponse & { used_by?: string[] }) | null
  >(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<"delete" | "upload" | null>(null);
  const [isPending, startTransition] = useTransition();
  const isBusy = !isHydrated || isPending || pendingAction !== null;
  const video = selectedFile?.type === "video/mp4";
  const previewUrl = useObjectUrl(selectedFile && !checkUpload(selectedFile) ? selectedFile : null);
  const { page, limit, setPage, changeLimit, searchParams } = useListPagination();
  const currentKind = searchParams.get("kind");
  const kind = currentKind === "image" || currentKind === "video" ? currentKind : undefined;
  const filter = entityTypeOptions.find(
    ({ value }) => value === searchParams.get("entity_type"),
  )?.value;
  const purpose = entityTypeOptions.find(
    ({ value }) => value === searchParams.get("purpose"),
  )?.value;
  const entityType = purpose ?? filter ?? "other";
  const [query, setQuery] = useState(searchParams.get("q")?.slice(0, 255) ?? "");
  const [result, setResult] = useState<AdminUploadListResponse | null>(initialData);
  const [listError, setListError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!initialData);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((n) => n + 1);
  const selectedFileInfo = result?.items.find((file) => file.id === currentFile?.id) ?? currentFile;
  const usage = selectedFileInfo?.used_by;
  const inCampaign = selectedFileInfo?.in_campaign === true;

  const loadFiles = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    setListError(null);
    try {
      const data = await adminUploadApi.getList(
        { page, limit, entity_type: filter, kind, q: query.trim() || undefined },
        getStoredAdminAccessToken(),
        signal,
      );
      if (signal.aborted) return;
      if (page > Math.max(1, data.pages)) {
        setPage(Math.max(1, data.pages));
        return;
      }
      setResult(data);
      setCurrentFile((open) => open ? data.items.find((item) => item.id === open.id) ?? null : null);
    } catch (error) {
      if (!signal.aborted)
        setListError(getAdminErrorMessage(error, "Не удалось загрузить медиатеку."));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [page, limit, filter, kind, query, setPage]);

  useLiveReload("staff-uploads catalog banners", () => setRevision(n => n + 1));
  useListRequest(loadFiles, !!initialData, query ? 250 : 0, revision);

  function clearSelection() {
    setCurrentFile(null);
    setStatusMessage(null);
    setErrorMessage(null);
  }

  function changeFilters(changes: { q?: string; entity_type?: string; kind?: string }) {
    clearSelection();
    if (changes.q !== undefined) setQuery(changes.q);
    setPage(1, changes);
  }

  function openFile(file: AdminUploadListResponse["items"][number]) {
    setCurrentFile(file);
    setStatusMessage(null);
    setErrorMessage(null);
    requestAnimationFrame(() =>
      document.getElementById("media-details")?.scrollIntoView({ block: "nearest" }),
    );
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(new URL(url, storefrontOrigin(window.location.origin)).href);
      setStatusMessage("Ссылка скопирована.");
      setErrorMessage(null);
    } catch {
      setStatusMessage(null);
      setErrorMessage("Скопируйте адрес файла вручную.");
    }
  }

  const selectedFileMeta = useMemo(() => {
    if (!selectedFile) return null;
    return `${selectedFile.type || "неизвестно"} · ${formatFileSize(selectedFile.size)}`;
  }, [selectedFile]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    event.target.value = "";
    clearSelection();
    if (file) setErrorMessage(checkUpload(file));
  };

  const handleUpload = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!selectedFile) {
      setErrorMessage("Выберите файл для загрузки.");
      return;
    }
    const issue = checkUpload(selectedFile);
    if (issue) {
      setErrorMessage(issue);
      return;
    }
    const token = getStoredAdminAccessToken();
    if (!token) {
      setErrorMessage("Войдите в панель управления заново.");
      return;
    }

    startTransition(async () => {
      try {
        setPendingAction("upload");
        setErrorMessage(null);
        const response = video
          ? await adminUploadApi.uploadStoryVideo(selectedFile, token)
          : await adminUploadApi.uploadImage({ entity_type: entityType, file: selectedFile }, token);

        setCurrentFile(response);
        setSelectedFile(null);
        setStatusMessage(video ? "Видео загружено в медиатеку." : "Изображение загружено в медиатеку.");
        setQuery("");
        setPage(1, {
          q: "",
          entity_type: filter ? response.entity_type ?? "" : "",
          kind: kind ? (video ? "video" : "image") : "",
        });
        refresh();
      } catch (err: unknown) {
        setStatusMessage(null);
        setErrorMessage(
          getAdminErrorMessage(
            err,
            "Не удалось загрузить файл. Проверьте файл или войдите заново.",
          ),
        );
      } finally {
        setPendingAction(null);
      }
    });
  };

  const handleDelete = async (): Promise<void> => {
    if (
      !currentFile ||
      isBusy ||
      loading ||
      !(await confirmAction(
        inCampaign
          ? "Удалить фото из рассылки?\nПокупатели больше не увидят это фото в сообщениях. Текст останется."
          : "Удалить файл из хранилища?\nДействие нельзя отменить.",
        { preview: currentFile.mime_type.startsWith("image/") ? currentFile.url : null },
      ))
    ) {
      return;
    }

    startTransition(async () => {
      try {
        setPendingAction("delete");
        setErrorMessage(null);
        const response = await adminUploadApi.deleteById(
          currentFile.id,
          getStoredAdminAccessToken(),
          inCampaign,
        );

        setCurrentFile(null);
        setSelectedFile(null);
        setStatusMessage(response.message || "Файл удалён.");
        refresh();
      } catch (err: unknown) {
        setStatusMessage(null);
        if (err instanceof AdminApiError && err.status === 409) refresh();
        setErrorMessage(
          getAdminErrorMessage(err, "Не удалось удалить файл. Проверьте права или войдите заново."),
        );
      } finally {
        setPendingAction(null);
      }
    });
  };

  return (
    <div className="space-y-6">
      <section className="shift-list-head flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 lg:flex-1 lg:basis-96">
          <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Медиатека</h1>
          <p className="hidden lg:block text-text-secondary mt-2">
            Выберите фото или видео, чтобы узнать, где используется файл, и скопировать ссылку.
          </p>
        </div>
        <label className="shift-upload bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg px-4 text-sm font-bold focus-within:ring-2 focus-within:ring-emerald-500 focus-within:ring-offset-2">
          <Upload size={17} />
          {selectedFile ? "Выбрать другой файл" : "Загрузить файл"}
          <input
            accept="image/jpeg,image/png,image/webp,video/mp4,.mp4"
            disabled={isBusy}
            className="sr-only"
            onChange={handleFileChange}
            type="file"
          />
        </label>
      </section>

      {selectedFile && (
        <form
          className="border-border bg-bg-primary flex flex-wrap items-center gap-5 rounded-lg border p-5"
          onSubmit={handleUpload}
        >
          <div className="w-28 shrink-0">
            {video && previewUrl ? (
              <video aria-label={selectedFile.name} className="max-h-48 w-full rounded-lg bg-black" controls muted playsInline src={previewUrl} />
            ) : (
              <PreviewPanel alt={selectedFile.name} previewUrl={previewUrl} />
            )}
          </div>
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="font-bold wrap-anywhere">{selectedFile.name}</h2>
            <p className="text-text-secondary mt-1 text-sm">{selectedFileMeta}</p>
            <p className="text-text-secondary mt-2 text-sm">
              {video
                ? "Видео MP4 до 20 МБ с кодеком H.264 можно добавить в историю через редактор баннера."
                : "После загрузки выберите фото в редакторе. Назначение помогает найти файл в медиатеке."}
            </p>
          </div>
          {!video && <label className="min-w-0 flex-1 basis-48">
            <span className="mb-2 block text-sm font-bold">Назначение нового файла</span>
            <select
              className={fieldClass}
              value={entityType}
              disabled={isBusy}
              onChange={(event) => setPage(page, { purpose: event.target.value })}
            >
              {entityTypeOptions.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={isBusy || !selectedFile || !!checkUpload(selectedFile)}
              className="bg-accent-primary text-accent-contrast h-11 rounded-lg px-4 text-sm font-bold disabled:opacity-60"
            >
              {pendingAction === "upload" ? "Загрузка…" : "Загрузить"}
            </button>
            <button
              type="button"
              className={buttonClass}
              disabled={isBusy}
              onClick={() => {
                setSelectedFile(null);
                setErrorMessage(null);
              }}
            >
              Отмена
            </button>
          </div>
        </form>
      )}

      <section className="border-border bg-bg-primary grid gap-4 rounded-lg border p-5 sm:grid-cols-2 lg:grid-cols-3">
        <label className="min-w-0">
          <span className="mb-2 block text-sm font-bold">Поиск по названию</span>
          <input
            type="search"
            className={fieldClass}
            placeholder="Имя файла"
            maxLength={255}
            value={query}
            onChange={(event) => changeFilters({ q: event.target.value })}
          />
        </label>
        <label className="min-w-0">
          <span className="mb-2 block text-sm font-bold">Назначение</span>
          <select
            aria-label="Назначение"
            className={fieldClass}
            value={filter ?? ""}
            onChange={(event) => changeFilters({ entity_type: event.target.value })}
          >
            <option value="">Все назначения</option>
            {entityTypeOptions.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0">
          <span className="mb-2 block text-sm font-bold">Тип файла</span>
          <select
            aria-label="Тип файла"
            className={fieldClass}
            value={kind ?? ""}
            onChange={(event) => changeFilters({ kind: event.target.value })}
          >
            <option value="">Все файлы</option>
            <option value="image">Фото</option>
            <option value="video">Видео</option>
          </select>
        </label>
      </section>

      {statusMessage && <Alert tone="success">{statusMessage}</Alert>}
      {errorMessage && <Alert tone="error">{errorMessage}</Alert>}

      {currentFile && (
        <section
          id="media-details"
          className="border-border bg-bg-primary scroll-mt-24 rounded-lg border p-5"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold">Информация о файле № {currentFile.id}</h2>
            <button
              type="button"
              aria-label="Закрыть информацию о файле"
              className={buttonClass}
              disabled={isBusy}
              onClick={clearSelection}
            >
              <X size={17} />
            </button>
          </div>
          {usage && usage.length > 0 && (
            <p className="text-text-secondary mt-2 text-sm">
              Чтобы удалить файл, сначала уберите его из связанных товаров, категорий и баннеров.
            </p>
          )}
          <div className="mt-4 grid gap-5 sm:grid-cols-[180px_minmax(0,1fr)] lg:grid-cols-[240px_minmax(0,1fr)]">
            {currentFile.mime_type === "video/mp4" ? (
              <video className="max-h-80 w-full rounded-lg bg-black" controls muted playsInline
                preload="metadata" src={currentFile.url} aria-label={currentFile.original_filename} />
            ) : (
              <a
                href={currentFile.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Открыть оригинал"
                className="cursor-zoom-in"
              >
                <PreviewPanel alt={currentFile.original_filename} previewUrl={currentFile.url} />
              </a>
            )}
            <div className="min-w-0">
              <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[145px_minmax(0,1fr)]">
                <FileInfo label="Файл" value={currentFile.original_filename} />
                <FileInfo
                  label="Тип и размер"
                  value={`${currentFile.mime_type} · ${formatFileSize(currentFile.size)}`}
                />
                <FileInfo
                  label="Хранилище"
                  value={
                    currentFile.storage_type === "local"
                      ? "Локальное (диск)"
                      : currentFile.storage_type === "s3"
                        ? "Облачное (S3)"
                        : currentFile.storage_type
                  }
                />
                <FileInfo label="Назначение" value={getEntityTypeLabel(currentFile.entity_type)} />
                {usage && (
                  <FileInfo
                    label="Использование"
                    value={usageLabels(usage, inCampaign).join(", ") || "Без привязки"}
                  />
                )}
                <FileInfo label="Дата" value={formatDateTime(currentFile.created_at)} />
                <FileInfo label="Адрес файла" value={currentFile.url} />
              </dl>
              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  className={buttonClass}
                  type="button"
                  onClick={() => copyLink(currentFile.url)}
                >
                  <Copy size={16} />
                  Скопировать ссылку
                </button>
                {canDelete && !usage?.length && (
                  <button
                    className={buttonClass + " text-error"}
                    disabled={isBusy || loading}
                    onClick={handleDelete}
                    type="button"
                  >
                    <Trash2 size={16} />
                    Удалить файл
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      <section aria-busy={loading} aria-label="Галерея файлов" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">
            Файлы{" "}
            {result && !listError && (
              <span className="text-text-secondary ml-1 text-sm">{result.total}</span>
            )}
          </h2>
          {(filter || kind || query) && (
            <button
              type="button"
              className="text-accent-primary text-sm font-bold hover:underline"
              onClick={() => changeFilters({ entity_type: "", kind: "", q: "" })}
            >
              Сбросить фильтры
            </button>
          )}
        </div>
        {listError ? (
          <Alert tone="error">
            {listError}{" "}
            <button type="button" className="underline" onClick={refresh}>
              Повторить
            </button>
          </Alert>
        ) : loading && !result ? (
          <p role="status" className="sr-only">
            Загружаем файлы…
          </p>
        ) : result?.items.length ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {result.items.map((file) => (
              <button
                key={file.id}
                type="button"
                disabled={isBusy}
                aria-pressed={file.id === currentFile?.id}
                onClick={() => openFile(file)}
                className="border-border bg-bg-primary hover:border-accent-primary aria-pressed:border-accent-primary min-w-0 rounded-xl border p-3 text-left transition-colors aria-pressed:ring-1 aria-pressed:ring-emerald-600"
              >
                <PreviewPanel alt="" previewUrl={file.url} video={file.mime_type === "video/mp4"} />
                <span
                  className="mt-3 block truncate text-sm font-bold"
                  title={file.original_filename}
                >
                  {file.original_filename}
                </span>
                <span className="text-text-secondary mt-1 block text-xs">
                  № {file.id} · {getEntityTypeLabel(file.entity_type)} · {formatFileSize(file.size)}
                </span>
                <FileUsage labels={usageLabels(file.used_by, file.in_campaign)} />
              </button>
            ))}
          </div>
        ) : (
          <p className="border-border bg-bg-primary text-text-secondary rounded-lg border p-8 text-center text-sm">
            {query
              ? "Файлов с таким именем не найдено. Измените запрос или сбросьте фильтры."
              : kind
                ? "По этим фильтрам нет файлов. Попробуйте изменить тип или назначение."
              : filter
                ? `Файлов с назначением «${getEntityTypeLabel(filter)}» пока нет.`
                : "В медиатеке пока нет файлов."}
          </p>
        )}
        {result && !listError && (
          <Pagination
            label="Страницы медиатеки"
            page={result.page}
            pages={result.pages}
            limit={limit}
            onLimitChange={changeLimit}
            onPageChange={setPage}
            disabled={loading}
            keepPosition
          />
        )}
      </section>
    </div>
  );
};

const fieldClass =
  "border-border focus:border-accent-primary h-11 min-w-0 w-full rounded-lg border bg-transparent px-3 text-sm outline-none";
const buttonClass =
  "border-border hover:bg-bg-hover inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg border px-3 text-sm font-bold transition disabled:opacity-60";

const usageLabels = (references: string[], inCampaign?: boolean) =>
  inCampaign ? [...references, "Рассылка покупателям"] : references;

const FileUsage = ({ labels }: { labels: string[] }) => (
  <span className="mt-2 block truncate text-xs font-semibold text-accent-primary" title={labels.join(", ")}>
    {labels[0] ?? "Без привязки"}
    {labels.length > 1 ? ` +${labels.length - 1}` : ""}
  </span>
);

const PreviewPanel = ({ alt, previewUrl, video }: { alt: string; previewUrl: string | null; video?: boolean }) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return (
    <span className="bg-bg-secondary relative grid aspect-square w-full place-items-center overflow-hidden rounded-lg">
      {previewUrl && video ? (
        <span className="text-sm font-bold">▶ MP4</span>
      ) : previewUrl && previewUrl !== failedUrl ? (
        <Image
          alt={alt}
          className="object-contain p-2"
          fill
          sizes="260px"
          src={previewUrl}
          onError={() => setFailedUrl(previewUrl)}
          unoptimized
        />
      ) : (
        <FileImage aria-label="Нет превью" className="text-text-muted" size={42} />
      )}
    </span>
  );
};

const FileInfo = ({ label, value }: { label: string; value: string }) => (
  <>
    <dt className="text-text-secondary text-sm">{label}</dt>
    <dd className="text-text-primary min-w-0 text-sm font-bold break-words">{value}</dd>
  </>
);

const Alert = ({ children, tone }: { children: React.ReactNode; tone: "error" | "success" }) => (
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

const useObjectUrl = (file: File | null): string | null => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setObjectUrl(null);
      return undefined;
    }

    const url = URL.createObjectURL(file);
    setObjectUrl(url);

    return () => URL.revokeObjectURL(url);
  }, [file]);

  return objectUrl;
};

const formatFileSize = (size: number): string => {
  if (size < 1024) {
    return `${size} Б`;
  }

  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} КБ`;
  }

  return `${(size / 1024 / 1024).toFixed(1)} МБ`;
};

const formatDateTime = (value: string): string => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};

const getEntityTypeLabel = (value?: string | null): string => {
  return entityTypeOptions.find((option) => option.value === value)?.label ?? "Другое";
};
