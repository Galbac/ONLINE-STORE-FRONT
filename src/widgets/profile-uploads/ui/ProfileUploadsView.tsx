"use client";

import { confirmAction } from "@/shared/ui/action-dialog";
import { Select } from "@/shared/ui/select";

import { type ChangeEvent, type FormEvent, useEffect, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { FileImage, Info, Search, Trash2, Upload } from "lucide-react";
import { authApi } from "@/entities/auth";
import { uploadApi, type UploadEntityType, type UploadFileResponse } from "@/entities/upload";
import { ROUTES } from "@/shared/config";
import { Button, Container, getStoredAccessToken } from "@/shared/ui";
import { extractErrorMessage } from "@/shared/api";

const entityTypeOptions: Array<{ label: string; value: UploadEntityType }> = [
  { label: "Другое", value: "other" },
  { label: "Товар", value: "product" },
  { label: "Категория", value: "category" },
  { label: "Баннер", value: "banner" },
  { label: "Пункт самовывоза", value: "pickup_point" },
];

export const ProfileUploadsView = () => {
  const [canManage, setCanManage] = useState(false);
  useEffect(() => {
    const token = getStoredAccessToken();
    if (token) void authApi.getMe(token)
      .then((user) => setCanManage(["admin", "manager"].includes(user.role)))
      .catch(() => setCanManage(false));
  }, []);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [entityType, setEntityType] = useState<UploadEntityType>("other");
  const [fileId, setFileId] = useState("");
  const [currentFile, setCurrentFile] = useState<UploadFileResponse | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<"upload" | "lookup" | "delete" | null>(null);
  const [isPending, startTransition] = useTransition();
  const isBusy = isPending || pendingAction !== null;

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    setSelectedFile(event.target.files?.[0] ?? null);
    event.target.value = "";
    setCurrentFile(null);
    setFileId("");
    setStatusMessage(null);
    setErrorMessage(null);
  };

  const handleUpload = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();

    if (!selectedFile) {
      setErrorMessage("Выберите изображение для загрузки.");
      return;
    }

    if (!selectedFile.type.startsWith("image/")) {
      setErrorMessage("Можно загрузить только изображение.");
      return;
    }

    const accessToken = getStoredAccessToken();

    startTransition(async () => {
      try {
        setPendingAction("upload");
        setErrorMessage(null);
        const response = await uploadApi.uploadImage(
          {
            file: selectedFile,
            entity_type: entityType,
          },
          accessToken,
        );

        setCurrentFile(response);
        setSelectedFile(null);
        setFileId(String(response.id));
        setStatusMessage("Изображение загружено.");
      } catch (err: unknown) {
        setStatusMessage(null);
        setErrorMessage(extractErrorMessage(err, "Не удалось загрузить изображение."));
      } finally {
        setPendingAction(null);
      }
    });
  };

  const handleLookup = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setCurrentFile(null);
    setStatusMessage(null);

    const parsedFileId = toPositiveInteger(fileId);

    if (parsedFileId === null) {
      setErrorMessage("Введите корректный номер файла.");
      return;
    }

    const accessToken = getStoredAccessToken();

    startTransition(async () => {
      try {
        setPendingAction("lookup");
        setErrorMessage(null);
        const response = await uploadApi.getById(parsedFileId, accessToken);

        setCurrentFile(response);
        setSelectedFile(null);
        setStatusMessage("Информация о файле обновлена.");
      } catch (err: unknown) {
        setStatusMessage(null);
        setErrorMessage(extractErrorMessage(err, "Не удалось получить информацию о файле."));
      } finally {
        setPendingAction(null);
      }
    });
  };

  const handleDelete = async (): Promise<void> => {
    if (!currentFile || !await confirmAction(`Удалить файл №${currentFile.id} из хранилища? Действие нельзя отменить.`)) {
      return;
    }

    const accessToken = getStoredAccessToken();

    startTransition(async () => {
      try {
        setPendingAction("delete");
        setErrorMessage(null);
        const response = await uploadApi.deleteById(currentFile.id, accessToken);

        setCurrentFile(null);
        setFileId("");
        setSelectedFile(null);
        setStatusMessage(response.message || "Файл удалён.");
      } catch (err: unknown) {
        setStatusMessage(null);
        setErrorMessage(extractErrorMessage(err, "Не удалось удалить файл."));
      } finally {
        setPendingAction(null);
      }
    });
  };

  return (
    <main className="bg-bg-primary min-h-[70vh]">
      <Container className="py-6 md:py-8">
        <nav className="text-text-secondary mb-8 flex flex-wrap items-center gap-2 text-sm">
          <Link className="hover:text-accent-primary" href={ROUTES.HOME} prefetch={false}>
            Главная
          </Link>
          <span>/</span>
          <Link className="hover:text-accent-primary" href={ROUTES.PROFILE}>
            Профиль
          </Link>
          <span>/</span>
          <span>Файлы</span>
        </nav>

        <header className="mb-8">
          <h1 className="text-text-primary text-4xl font-bold md:text-5xl">Загрузка файлов</h1>
          <p className="text-text-secondary mt-4 max-w-2xl leading-7">
            Проверьте информацию по номеру файла. Загрузка и удаление доступны администратору и менеджеру.
          </p>
        </header>

        {statusMessage ? (
          <p role="status" className="text-success mb-4 rounded-lg bg-green-50 px-4 py-3 text-sm">
            {statusMessage}
          </p>
        ) : null}
        {errorMessage ? (
          <p role="alert" className="text-error mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm">{errorMessage}</p>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(360px,0.65fr)]">
          {canManage ? <section className="border-border rounded-lg border bg-white p-5 shadow-[0_14px_40px_rgb(20_28_18/0.06)] md:p-7">
            <h2 className="text-text-primary flex items-center gap-3 text-2xl font-bold">
              <Upload className="text-accent-primary" size={28} />
              Загрузить изображение
            </h2>

            <form className="mt-6 space-y-5" onSubmit={handleUpload}>
              <label className="border-border hover:border-accent-primary block cursor-pointer rounded-lg border border-dashed p-6 transition">
                <span className="text-text-primary flex items-center gap-3 font-bold">
                  <FileImage className="text-accent-primary" size={28} />
                  <span className="min-w-0 wrap-anywhere">{selectedFile?.name ?? "Выберите файл"}</span>
                </span>
                <span className="text-text-secondary mt-2 block text-sm">
                  Выберите изображение в формате JPG, PNG или WebP.
                </span>
                <input
                  className="sr-only"
                  type="file"
                  accept="image/*"
                  disabled={isBusy}
                  onChange={handleFileChange}
                />
              </label>

              <div className="block">
                <span className="mb-3 block text-sm font-bold">Назначение</span>
                <Select label="Назначение загрузки" value={entityType} onChange={(value) => setEntityType(value as UploadEntityType)} options={entityTypeOptions} />
              </div>

              <Button className="h-12 w-full gap-2" type="submit" disabled={isBusy || !selectedFile?.type.startsWith("image/")}>
                <Upload size={18} />
                Загрузить
              </Button>
            </form>
          </section> : null}

          <section className="border-border rounded-lg border bg-white p-5 shadow-[0_14px_40px_rgb(20_28_18/0.06)] md:p-7">
            <h2 className="text-text-primary flex items-center gap-3 text-2xl font-bold">
              <Search className="text-accent-primary" size={28} />
              Найти файл
            </h2>
            <form className="mt-6 flex flex-col gap-3 sm:flex-row" onSubmit={handleLookup}>
              <input
                className="border-border h-12 min-w-0 flex-1 rounded-lg border px-4 text-sm outline-none"
                inputMode="numeric"
                aria-label="Номер файла"
                placeholder="Номер файла"
                value={fileId}
                disabled={isBusy}
                onChange={(event) => {
                  setFileId(event.target.value);
                  setCurrentFile(null);
                  setStatusMessage(null);
                  setErrorMessage(null);
                }}
              />
              <Button className="h-12 gap-2" type="submit" disabled={isBusy || toPositiveInteger(fileId) === null}>
                <Search size={18} />
                Найти
              </Button>
            </form>
          </section>
        </div>

        <section className="border-border mt-6 rounded-lg border bg-white p-5 shadow-[0_14px_40px_rgb(20_28_18/0.06)] md:p-7">
          <h2 className="text-text-primary flex items-center gap-3 text-2xl font-bold">
            <Info className="text-accent-primary" size={28} />
            Информация о файле
          </h2>

          {currentFile ? (
            <div className="mt-6 grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
              <div className="border-border bg-bg-primary overflow-hidden rounded-lg border">
                <div className="relative aspect-square w-full">
                  <Image
                    className="object-cover"
                    src={currentFile.url}
                    alt={currentFile.original_filename}
                    fill
                    sizes="(max-width: 640px) 100vw, 320px"
                    unoptimized={currentFile.url.startsWith("blob:")}
                  />
                </div>
              </div>
              <div>
                <dl className="grid gap-4 sm:grid-cols-[180px_minmax(0,1fr)]">
                  <FileInfo label="Номер" value={String(currentFile.id)} />
                  <FileInfo label="Файл" value={currentFile.original_filename} />
                  <FileInfo label="Тип файла" value={currentFile.mime_type} />
                  <FileInfo label="Размер" value={formatFileSize(currentFile.size)} />
                  <FileInfo label="Хранилище" value={currentFile.storage_type} />
                  <FileInfo label="Назначение" value={currentFile.entity_type ?? "Не указано"} />
                  <FileInfo label="Дата" value={formatDateTime(currentFile.created_at)} />
                  <FileInfo label="Адрес файла" value={currentFile.url} />
                </dl>
                {canManage ? <Button
                  className="mt-6 h-12 gap-2 bg-red-600 text-white hover:bg-red-700"
                  type="button"
                  disabled={isBusy}
                  onClick={handleDelete}
                >
                  <Trash2 size={18} />
                  Удалить файл
                </Button> : null}
              </div>
            </div>
          ) : (
            <div className="text-text-secondary bg-bg-hover mt-6 rounded-lg p-6 text-sm">
              {canManage ? "Загрузите изображение или найдите файл по номеру." : "Введите ID файла для просмотра."}
            </div>
          )}
        </section>
      </Container>
    </main>
  );
};

interface FileInfoProps {
  label: string;
  value: string;
}

const FileInfo = ({ label, value }: FileInfoProps) => {
  return (
    <>
      <dt className="text-text-secondary">{label}</dt>
      <dd className="text-text-primary min-w-0 font-bold break-words">{value}</dd>
    </>
  );
};

const toPositiveInteger = (value: string): number | null => {
  const parsed = Number(value);

  if (!/^\d+$/.test(value.trim()) || !Number.isSafeInteger(parsed) || parsed < 1) {
    return null;
  }

  return parsed;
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
