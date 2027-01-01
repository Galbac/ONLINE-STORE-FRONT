"use client";

import { confirmNavigation, useUnsavedChanges } from "@/shared/lib/useUnsavedChanges";
import { confirmAction } from "@/shared/ui/action-dialog";
import { saveInTransition } from "@/shared/lib/useFormChanges";
import React, { useCallback, useEffect, useState, useTransition } from "react";
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  Save,
  ShieldCheck,
} from "lucide-react";

import {
  legalDocumentApi,
  type AdminLegalDocumentListItem,
  type LegalDocument,
} from "@/entities/legal-document";
import { LEGAL_DOCUMENTS } from "@/shared/config";
import { AdminApiError, getAdminErrorMessage } from "@/shared/api";
import { RichTextEditor } from "@/widgets/admin-rich-editor";

const documentLinks = Object.values(LEGAL_DOCUMENTS);

interface AdminLegalDocumentsViewProps {
  initialDocuments: AdminLegalDocumentListItem[];
  initialActiveDoc?: LegalDocument | null;
}

export const AdminLegalDocumentsView: React.FC<AdminLegalDocumentsViewProps> = ({
  initialDocuments,
  initialActiveDoc = null,
}) => {
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [documents, setDocuments] = useState<AdminLegalDocumentListItem[]>(initialDocuments);
  const [selectedSlug, setSelectedSlug] = useState<string>(
    initialActiveDoc?.slug || initialDocuments[0]?.slug || "offer",
  );
  const website = documentLinks.find((item) => item.slug === selectedSlug)?.href;
  const [currentDoc, setCurrentDoc] = useState<LegalDocument | null>(initialActiveDoc);
  const [isLoadingDoc, setIsLoadingDoc] = useState<boolean>(!initialActiveDoc);

  // Form states for the currently selected document
  const [description, setDescription] = useState(initialActiveDoc?.description ?? "");
  const [contentHtml, setContentHtml] = useState(initialActiveDoc?.content_html ?? "");
  const [isActive, setIsActive] = useState(initialActiveDoc?.is_active ?? true);
  const [isPending, startTransition] = useTransition();
  const hasChanges = !!currentDoc && (description !== (currentDoc.description ?? "")
    || contentHtml !== currentDoc.content_html || isActive !== currentDoc.is_active);

  const showDocument = useCallback((doc: LegalDocument) => {
    setCurrentDoc(doc);
    setStale(false);
    setDocuments(prev => prev.map(item => item.slug === doc.slug ? {
      ...item, description: doc.description, is_active: doc.is_active, updated_date: doc.updated_date,
    } : item));
    setDescription(doc.description ?? "");
    setContentHtml(doc.content_html ?? "");
    setIsActive(doc.is_active);
  }, []);

  useEffect(() => {
    if (currentDoc?.slug === selectedSlug) return;
    let active = true;
    setIsLoadingDoc(true);
    setError(null);
    legalDocumentApi.getAdminBySlug(selectedSlug)
      .then((doc) => {
        if (!active) return;
        showDocument(doc);
        setIsLoadingDoc(false);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setIsLoadingDoc(false);
        setError(getAdminErrorMessage(cause, "Не удалось загрузить документ."));
      });
    return () => { active = false; };
  }, [selectedSlug, loadAttempt, currentDoc, showDocument]);

  const reloadDocument = async () => {
    if (isPending || isLoadingDoc || !await confirmAction(
      "Загрузить новую версию?\nНесохранённые правки в этом документе будут потеряны.",
      { accept: "Загрузить", cancel: "Вернуться к правкам" },
    )) return;
    setIsLoadingDoc(true);
    try {
      const latest = await legalDocumentApi.getAdminBySlug(selectedSlug);
      showDocument(latest);
      setError(null);
    } catch (err) {
      setError(getAdminErrorMessage(err, "Не удалось загрузить документ. Черновик сохранён в форме."));
    } finally {
      setIsLoadingDoc(false);
    }
  };

  // Mark changes
  const handleContentChange = (val: string) => {
    setContentHtml(val);
  };

  const handleDescriptionChange = (val: string) => {
    setDescription(val);
  };

  const handleActiveToggle = () => {
    setIsActive(!isActive);
  };

  const missingContent = isActive && !contentHtml.replace(/<[^>]*>|&nbsp;/gi, "").trim();
  const handleSave = useCallback(async () => {
    if (missingContent || !hasChanges || isPending || isLoadingDoc || !currentDoc || currentDoc.slug !== selectedSlug) return false;
    setError(null);
    return saveInTransition(startTransition, async () => {
      try {
        const updated = await legalDocumentApi.updateAdmin(selectedSlug, {
          expected_updated_date: currentDoc.updated_date,
          description: description.trim() || null,
          content_html: contentHtml,
          is_active: isActive,
        });

        showDocument(updated);

        return true;
      } catch (err: unknown) {
        if (err instanceof AdminApiError && err.status === 409) {
          setStale(true);
          setError("Другой сотрудник изменил документ. Ваши правки остались в форме.");
        } else {
          setError(getAdminErrorMessage(err, "Не удалось сохранить документ."));
        }
        return false;
      }
    });
  }, [selectedSlug, description, contentHtml, isActive, missingContent, isPending, isLoadingDoc, currentDoc, hasChanges, showDocument]);

  useUnsavedChanges(hasChanges, handleSave);

  // Keyboard shortcut Ctrl+S / Cmd+S
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleSave]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="shift-list-head flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="text-accent-primary hidden lg:block" size={24} />
            <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">
              Оферта и юридические документы
            </h1>
          </div>
          <p className="text-text-secondary mt-1 text-sm">
            Правила программы лояльности публикуются в приложении в разделе «О приложении».
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {website && (
            <a
              href={website}
              target="_blank"
              rel="noreferrer"
              className="border-border bg-bg-primary hover:bg-bg-secondary text-text-primary inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition"
            >
              <ExternalLink size={14} />
              Открыть на сайте
            </a>
          )}

          {hasChanges && currentDoc && (
            <button
              type="button"
              disabled={isLoadingDoc || isPending}
              className="border-border bg-bg-primary hover:bg-bg-secondary text-text-primary h-10 rounded-lg border px-3 text-xs font-semibold transition disabled:opacity-60"
              onClick={async () => {
                if (await confirmAction("Сбросить несохранённые изменения?")) {
                  showDocument(currentDoc);
                  setError(null);
                }
              }}
            >
              Сбросить
            </button>
          )}
          <button
            type="button"
            onClick={handleSave}
            data-save-button data-quick-save disabled={missingContent || !hasChanges || isPending || isLoadingDoc || !currentDoc || currentDoc.slug !== selectedSlug}
            className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-10 items-center gap-2 rounded-lg px-4 text-xs font-bold transition disabled:opacity-60 shadow-xs active:scale-98 cursor-pointer"
          >
            <Save size={15} />
            {isPending ? "Сохранение..." : "Сохранить документ"}
          </button>
        </div>
      </section>

      {/* Document Selector Tabs */}
      <nav className="flex flex-wrap gap-2 border-b border-border pb-3">
        {documents.map((doc) => {
          const isSelected = doc.slug === selectedSlug;
          return (
            <button
              key={doc.slug}
              type="button"
              disabled={isPending || isLoadingDoc}
              aria-pressed={isSelected}
              onClick={async () => {
                if (doc.slug !== selectedSlug) {
                  if (!await confirmNavigation()) return;
                  setStale(false);
                  setCurrentDoc(null);
                  setSelectedSlug(doc.slug);
                  setIsLoadingDoc(true);
                }
              }}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                isSelected
                  ? "bg-accent-primary text-accent-contrast shadow-sm"
                  : "bg-bg-primary text-text-secondary hover:text-text-primary border border-border hover:border-accent-primary/50"
              }`}
            >
              <FileText size={15} />
              <span>{documentLinks.find((item) => item.slug === doc.slug)?.title ?? doc.title}</span>
              {doc.is_active ? (
                <span
                  className={`size-2 rounded-full ${
                    isSelected ? "bg-accent-contrast" : "bg-emerald-500"
                  }`}
                  title="Активен"
                />
              ) : (
                <span className="size-2 rounded-full bg-slate-400" title="Отключен" />
              )}
            </button>
          );
        })}
      </nav>

      {error ? <div role="alert" className="space-y-3 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
        <p>{error}</p>
        {stale && currentDoc && (
          <button type="button" className="min-h-10 font-bold underline" disabled={isLoadingDoc || isPending} onClick={reloadDocument}>
            Загрузить изменения
          </button>
        )}
        {!currentDoc ? <button type="button" className="font-bold underline" disabled={isLoadingDoc} onClick={() => setLoadAttempt(value => value + 1)}>Повторить загрузку</button> : null}
      </div> : null}
      {/* Editor & Metadata Form */}
      {isLoadingDoc && !currentDoc ? (
        <p role="status" className="text-sm text-text-secondary">Загружаем документ…</p>
      ) : null}
      {currentDoc ? (
        <div className="space-y-4" aria-busy={isLoadingDoc || isPending} inert={isLoadingDoc || isPending}>
          <div className="border-border bg-bg-primary shadow-soft rounded-xl border p-4 sm:p-5 space-y-4">
            <div>
              <label className="block text-xs font-bold text-text-primary mb-1.5">
                Краткое описание (подзаголовок для покупателей)
              </label>
              <textarea
                aria-label="Краткое описание документа"
                maxLength={500}
                value={description}
                onChange={(e) => handleDescriptionChange(e.target.value)}
                placeholder="Документ описывает основные условия заказа, оплаты, доставки, самовывоза, возврата..."
                className="border-border focus:border-accent-primary bg-bg-secondary/40 text-text-primary min-h-16 w-full resize-y rounded-lg border px-3 py-2 text-xs leading-5 outline-none transition"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border text-xs">
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={handleActiveToggle}
                  className="size-4 rounded accent-emerald-600"
                />
                <span className="font-bold text-text-primary">
                  {selectedSlug === "loyalty" ? "Показывать правила в приложении" : "Показывать документ на сайте и в приложении"}
                </span>
              </label>

              {currentDoc?.updated_date && (
                <span className="text-text-secondary flex items-center gap-1.5">
                  <CheckCircle2 size={13} className="text-emerald-500" />
                  Последнее обновление:{" "}
                  <strong className="font-medium text-text-primary">
                    {new Date(currentDoc.updated_date).toLocaleString("ru-RU")}
                  </strong>
                </span>
              )}
            </div>
          </div>

          {/* Word-like WYSIWYG Editor */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-bold uppercase tracking-wider text-text-secondary">
                Текст документа
              </label>
              <span className="hidden text-[11px] text-text-secondary xl:inline">
                Горячие клавиши: <strong>Ctrl+B</strong> (жирный), <strong>Ctrl+U</strong> (подчеркивание), <strong>Ctrl+S</strong> (сохранить)
              </span>
            </div>

            <RichTextEditor
              value={contentHtml}
              onChange={handleContentChange}
              placeholder="Начните вводить текст юридического документа или вставьте готовый текст из Word..."
              minHeight="520px"
            />
          </div>

          {/* Bottom Save Bar */}
          <div className="hidden justify-end pt-2 lg:flex">
            <button
              type="button"
              onClick={handleSave}
              data-save-button disabled={missingContent || !hasChanges || isPending || isLoadingDoc}
              className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex h-11 items-center gap-2 rounded-xl px-6 text-sm font-bold transition disabled:opacity-60 shadow-sm active:scale-98 cursor-pointer"
            >
              <Save size={16} />
              {isPending ? "Сохранение..." : "Сохранить документ"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};
