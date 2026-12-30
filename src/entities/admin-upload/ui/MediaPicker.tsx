"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Images, X } from "lucide-react";
import { getAdminErrorMessage, getStoredAdminAccessToken } from "@/shared/api";
import { useModalFocus } from "@/shared/lib/useModalFocus";
import { adminUploadApi } from "../api/adminUploadApi";
import type { AdminUploadListResponse } from "../types";

interface Props {
  label: string;
  kind: "image" | "video";
  disabled?: boolean;
  onSelect: (url: string, size: number) => void;
}

export function MediaPicker({ label, kind, disabled, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button" disabled={disabled}
        className="text-accent-primary inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-2 text-sm font-semibold hover:underline disabled:opacity-50"
        aria-haspopup="dialog" onClick={() => setOpen(true)}
      >
        <Images size={17} /> {label}
      </button>
      {open && <Library kind={kind} onSelect={onSelect} close={() => setOpen(false)} />}
    </>
  );
}

function Library({ kind, onSelect, close }: Pick<Props, "kind" | "onSelect"> & { close: () => void }) {
  const ref = useModalFocus<HTMLDivElement>(true, close);
  const [result, setResult] = useState<AdminUploadListResponse | null>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const title = kind === "video" ? "Видео из медиатеки" : "Фото из медиатеки";
  useEffect(() => {
    const controller = new AbortController();
    const id = window.setTimeout(async () => {
      try {
        const data = await adminUploadApi.getList({ kind, q: query.trim() || undefined, page, limit: 12 }, getStoredAdminAccessToken(), controller.signal);
        if (!controller.signal.aborted) {
          setResult(data);
          ref.current?.querySelector("[data-media-results]")?.scrollTo(0, 0);
        }
      } catch (err) {
        if (!controller.signal.aborted) setError(getAdminErrorMessage(err, "Не удалось загрузить файлы"));
      }
    }, query ? 240 : 0);
    return () => { window.clearTimeout(id); controller.abort(); };
  }, [attempt, page, query, kind, ref]);

  function load(next: number) {
    setResult(null);
    setError("");
    setPage(next);
  }
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/45 sm:items-center sm:p-5"
      onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title}
        className="bg-bg-primary text-text-primary flex h-[84dvh] max-h-[46rem] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl pb-[var(--sab)] shadow-xl sm:rounded-3xl sm:pb-0">
        <div className="border-border flex items-center justify-between gap-2 px-5 pt-3">
          <h3 className="text-lg font-bold">{title}</h3>
          <button type="button" aria-label="Закрыть медиатеку" className="grid size-11 place-items-center" onClick={close}><X size={20} /></button>
        </div>
        <input type="search" autoComplete="off" maxLength={255} aria-label="Имя файла" placeholder="Поиск по имени файла"
          value={query} onChange={event => { setQuery(event.target.value); load(1); }}
          className="bg-bg-secondary focus:ring-accent-primary mx-5 my-3 min-h-11 rounded-xl px-4 text-base outline-none focus:ring-2" />
        <div data-media-results className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-2">
          {error ? <div role="alert" className="text-error space-y-4 text-sm">
            <p>{error}</p>
            <button type="button" className="min-h-11 font-semibold" onClick={() => { load(page); setAttempt(n => n + 1); }}>Повторить</button>
          </div> : !result ? (
            <p className="text-text-secondary py-5 text-center text-sm" role="status">Загружаем файлы…</p>
          ) : result.items.length === 0 ? (
            <p className="text-text-secondary py-5 text-center text-sm" role="status">{query ? "Файлы с таким именем не найдены" : "Файлов этого типа пока нет"}</p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {result.items.map(file => (
                <li className="border-border overflow-hidden rounded-2xl border" key={file.id}>
                  {kind === "video" && <video src={file.url} className="aspect-square w-full bg-black" controls muted playsInline preload="metadata" />}
                  <button type="button" className="hover:bg-bg-hover focus-visible:ring-accent-primary block w-full text-left focus-visible:ring-2 focus-visible:ring-inset"
                    aria-label={`Выбрать ${file.original_filename}`} onClick={() => { onSelect(file.url, file.size); close(); }}>
                    {kind === "image" && <Image alt="" unoptimized src={file.url} width={200} height={200} className="bg-bg-secondary aspect-square w-full object-contain" />}
                    <span className="block truncate px-3 pt-3 text-xs font-medium" title={file.original_filename}>{file.original_filename}</span>
                    <span className="text-accent-primary block p-3 text-sm font-semibold">Выбрать</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="border-border flex min-h-14 items-center justify-between border-t px-4 text-sm">
          <button type="button" className="grid size-11 place-items-center disabled:opacity-30" aria-label="Предыдущие файлы" disabled={!result || page === 1} onClick={() => load(page - 1)}><ChevronLeft size={20} /></button>
          <span className="text-text-secondary" aria-live="polite">{result && result.pages > 0 && `${page} из ${result.pages} · Файлов ${result.total}`}</span>
          <button type="button" className="grid size-11 place-items-center disabled:opacity-30" aria-label="Следующие файлы" disabled={!result || page >= result.pages} onClick={() => load(page + 1)}><ChevronRight size={20} /></button>
        </div>
      </div>
    </div>, document.querySelector(".admin-workspace") ?? document.body,
  );
}
