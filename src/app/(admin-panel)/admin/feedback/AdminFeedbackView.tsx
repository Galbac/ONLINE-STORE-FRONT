"use client";

import Link from "next/link";
import { ROUTES } from "@/shared/config";
import { supportRequest } from "@/shared/api/supportSocket";

import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { Pagination, useListPagination, useListRequest } from "@/shared/ui/pagination";
import { useCallback, useEffect, useState, useTransition } from "react";
import { STATUS_OPTIONS, initialFilters, readFilters, feedbackParams } from "./filters";
import { createPortal } from "react-dom";
import { CheckCircle2, Mail, MessageSquare, Phone, Send, X } from "lucide-react";
import { getAdminErrorMessage, getStoredAdminAccessToken } from "@/shared/api";
import { Button } from "@/shared/ui";
import { formatPhoneMask } from "@/shared/lib/format/phone";
import { useModalFocus } from "@/shared/lib/useModalFocus";

const createdAtFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow",
});

interface FeedbackItem {
  id: number;
  name: string;
  email?: string | null;
  phone?: string | null;
  subject: string;
  message: string;
  order_id?: number | null;
  status: "new" | "in_progress" | "resolved";
  created_date: string;
  attachments: FeedbackAttachmentInfo[];
  can_reply_in_app?: boolean;
  replies?: { id: number; message: string; created_date: string; from_support: boolean }[];
}

interface FeedbackAttachmentInfo { id: number; filename: string; mime_type: string; size: number }

const fieldClass = "mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal text-slate-900";

export interface FeedbackPage {
  limit: number;
  items: FeedbackItem[];
  page: number;
  total: number;
  overall_total: number;
  status_counts: Record<string, number>;
  subjects: string[];
  pages: number;
}

function AttachmentPreview({feedbackId, attachment}: {feedbackId: number; attachment: FeedbackAttachmentInfo}) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const closePreview = () => setExpanded(false);
  const dialogRef = useModalFocus<HTMLDivElement>(expanded, closePreview);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const togglePreview = async () => {
    if (url) {
      setUrl(null);
      return;
    }
    setPending(true); setError(null);
    try {
      const token = getStoredAdminAccessToken();
      const response = await fetch(`/api/admin/feedback/${feedbackId}/attachments/${attachment.id}`, {headers: token ? {Authorization: `Bearer ${token}`} : {}});
      if (!response.ok) throw new Error("Не удалось загрузить фотографию. Попробуйте снова.");
      setUrl(URL.createObjectURL(await response.blob()));
    } catch (cause: unknown) { setError(getAdminErrorMessage(cause, "Не удалось загрузить фотографию.")); }
    finally { setPending(false); }
  };
  return <div className="min-w-0 space-y-2 rounded-xl border border-slate-200 p-3">
    <button
      type="button"
      aria-expanded={Boolean(url)}
      disabled={pending}
      onClick={() => void togglePreview()}
      className="min-h-11 break-all text-left text-xs font-semibold text-emerald-700 underline disabled:opacity-50"
    >
      {pending ? "Загрузка…" : `${url ? "Скрыть" : "Открыть"} фото: ${attachment.filename}`}
    </button>
    {error ? <p role="alert" className="text-xs text-rose-700">{error}</p> : null}
    {url ? <div className="space-y-2">
      {/* Authenticated blob URLs keep private photos out of public media. */}
      <button
        type="button"
        aria-label={`Увеличить фото ${attachment.filename}`}
        aria-haspopup="dialog"
        className="block max-w-full cursor-zoom-in rounded-lg"
        onClick={() => setExpanded(true)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={`Вложение к обращению: ${attachment.filename}`} className="max-h-96 max-w-full rounded-lg object-contain" />
      </button>
      {expanded && createPortal(
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={`Просмотр фотографии ${attachment.filename}`}
          className="fixed inset-0 z-[9999] flex cursor-zoom-out items-center justify-center bg-black/85 p-2 sm:p-5"
          onClick={(event) => {
            if (event.target === event.currentTarget) closePreview();
          }}
        >
          <button
            type="button"
            onClick={closePreview}
            aria-label="Закрыть фотографию"
            className="absolute right-3 top-3 grid size-11 cursor-pointer place-items-center rounded-full bg-white text-slate-800 shadow-md hover:bg-slate-100"
          >
            <X size={22} />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={attachment.filename} className="pointer-events-none h-full w-full object-contain" />
        </div>,
        document.body,
      )}
      <a href={url} download={attachment.filename} className="mr-4 text-xs text-emerald-700 underline">Скачать фотографию</a>
      <button type="button" onClick={() => setUrl(null)} className="min-h-11 text-xs text-slate-600 underline">Скрыть фотографию</button>
    </div> : null}
  </div>;
}

export default function AdminFeedbackView({ ticket }: { ticket: number | undefined }) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [result, setResult] = useState<FeedbackPage | null>(null);
  const [revision, setRevision] = useState(0);
  useLiveReload("staff-support", () => setRevision(value => value + 1));
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [replyText, setReplyText] = useState("");
  const [sendEmail, setSendEmail] = useState(true);
  const [isReplying, startTransition] = useTransition();
  const [pendingStatus, setPendingStatus] = useState<Pick<FeedbackItem, "id" | "status"> | null>(null);
  const isPending = isReplying || pendingStatus !== null;
  const replyTooShort = Array.from(replyText.trim()).length < 2;

  const { page, setPage, limit, changeLimit, searchParams } = useListPagination();
  const [filters, setFilters] = useState<typeof initialFilters>(() => ticket ? initialFilters : readFilters(searchParams));
  const invalidDates = Boolean(filters.from && filters.to && filters.from > filters.to);
  const visible = invalidDates ? [] : result?.items ?? [];
  const counts = invalidDates ? {} : result?.status_counts ?? {};
  const matchingCount = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const pagination = !ticket && !invalidDates && (
    <Pagination label="Страницы обращений" page={result?.page ?? page} pages={result?.pages ?? 0}
      disabled={isLoading || isPending} limit={result?.limit ?? limit} onLimitChange={changeLimit} onPageChange={setPage} keepPosition />
  );

  function changeFilters(changes: Partial<typeof initialFilters>) {
    const next = { ...filters, ...changes };
    setFilters(next);
    setPage(1, {
      q: next.search, status: next.status, subject: next.subject, from: next.from, to: next.to,
      with_photos: next.withPhotos ? "true" : "",
    });
  }

  const loadFeedback = useCallback(async (signal?: AbortSignal) => {
    const token = getStoredAdminAccessToken();
    if (!token || invalidDates) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await supportRequest<FeedbackPage>("staff_list", token, {
        page, limit, feedback_id: ticket, ...feedbackParams(filters),
      });
      if (signal?.aborted) return;
      if (page > Math.max(1, data.pages)) setPage(Math.max(1, data.pages));
      else setResult(data);
    } catch (error: unknown) {
      if (signal?.aborted) return;
      setResult(null);
      setErrorMessage(getAdminErrorMessage(error, "Не удалось загрузить обращения."));
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, [page, limit, filters, invalidDates, setPage, ticket]);

  useListRequest(loadFeedback, false, filters.search ? 250 : 0, revision);

  const applyStatus = (updated: FeedbackItem) => {
    setResult((previous) => previous && ({
      ...previous,
      items: previous.items.map((item) => item.id === updated.id ? updated : item),
    }));
    window.dispatchEvent(new Event("admin:counts-updated"));
    setRevision((value) => value + 1);
  };

  const handleReply = (feedbackId: number) => {
    const token = getStoredAdminAccessToken();
    if (!token || isPending || replyTooShort) return;

    setErrorMessage(null);
    startTransition(async () => {
      try {
        const updated = await supportRequest<FeedbackItem>(
          "staff_reply", token, { message: replyText.trim(), send_email: sendEmail }, feedbackId,
        );
        applyStatus(updated);
        setReplyText("");
        setSelectedId(null);
      } catch (error: unknown) {
        setErrorMessage(getAdminErrorMessage(error, "Не удалось отправить ответ."));
      }
    });
  };

  const handleStatusChange = async (feedbackId: number, status: FeedbackItem["status"]) => {
    const token = getStoredAdminAccessToken();
    if (!token || isPending) return;
    setErrorMessage(null);
    setPendingStatus({ id: feedbackId, status });
    try {
      const updated = await supportRequest<FeedbackItem>("staff_status", token, { status }, feedbackId);
      applyStatus(updated);
      if (updated.status === "resolved" && selectedId === feedbackId) {
        setSelectedId(null);
        setReplyText("");
      }
    } catch (error: unknown) {
      setErrorMessage(getAdminErrorMessage(error, "Не удалось изменить статус обращения."));
    } finally {
      setPendingStatus(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Обращения покупателей</h1>
        <p className="text-xs text-slate-500">Вопросы, отзывы и запросы в службу поддержки магазина</p>
      </div>

      {errorMessage ? <div role="alert" className="space-y-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700"><p>{errorMessage}</p><Button disabled={isLoading || isPending} variant="secondary" onClick={() => void loadFeedback()}>Повторить загрузку</Button></div> : null}
      {isLoading && !result ? <p role="status" className="sr-only">Загрузка обращений…</p> : null}

      {ticket && <Link className="text-accent-primary inline-flex min-h-11 items-center text-sm font-semibold" href={ROUTES.ADMIN_FEEDBACK}>Показать все обращения</Link>}
      {!ticket && (result?.overall_total ?? 0) > 0 && (
        <section id="feedback-filters" aria-busy={isLoading} aria-label="Фильтры обращений" className="scroll-mt-24 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="flex flex-wrap gap-2">
            {STATUS_OPTIONS.map(([status, label]) => (
              <button
                key={status}
                type="button"
                aria-pressed={filters.status === status}
                onClick={() => changeFilters({ status })}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 aria-pressed:border-emerald-700 aria-pressed:bg-emerald-700 aria-pressed:text-white"
              >
                {label}
                <span className="tabular-nums">{status ? counts[status] ?? 0 : matchingCount}</span>
              </button>
            ))}
          </div>
          <div className="grid gap-3 text-xs font-semibold text-slate-700 sm:grid-cols-2 xl:grid-cols-[2fr_1.5fr_1fr_1fr]">
            <label className="min-w-0">
              Поиск
              <input type="search" maxLength={300} className={fieldClass} value={filters.search}
                placeholder="Номер обращения, имя, телефон, почта или текст"
                onChange={(event) => changeFilters({ search: event.target.value })} />
            </label>
            <details className="sm:col-span-2 xl:col-span-3" open={invalidDates || undefined}>
              <summary className="cursor-pointer py-3 text-sm text-accent-primary">
                Тема и даты {filters.subject || filters.from || filters.to ? "· Фильтр включён" : ""}
              </summary>
              <div className="grid gap-3 sm:grid-cols-3">
            <label className="min-w-0">
              Тема обращения
              <select className={fieldClass} value={filters.subject} onChange={(event) => changeFilters({ subject: event.target.value })}>
                <option value="">Все темы</option>
                {result?.subjects.map((subject) => <option key={subject} value={subject}>{subject}</option>)}
              </select>
            </label>
            <label className="min-w-0">
              Дата с
              <input type="date" className={fieldClass} value={filters.from} max={filters.to} aria-invalid={invalidDates}
                onChange={(event) => changeFilters({ from: event.target.value })} />
            </label>
            <label className="min-w-0">
              Дата по
              <input type="date" className={fieldClass} value={filters.to} min={filters.from} aria-invalid={invalidDates}
                onChange={(event) => changeFilters({ to: event.target.value })} />
            </label>
              </div>
            </details>
          </div>
          {invalidDates && <p role="alert" className="text-sm text-rose-700">Дата начала должна быть не позже даты окончания.</p>}
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <label className="flex items-center gap-2 text-slate-700">
              <input type="checkbox" className="size-4 accent-emerald-700" checked={filters.withPhotos}
                onChange={(event) => changeFilters({ withPhotos: event.target.checked })} />
              Только с фото
            </label>
            <button type="button" className="font-semibold text-emerald-700 hover:underline disabled:text-slate-400 disabled:no-underline"
              disabled={!Object.values(filters).some(Boolean)} onClick={() => changeFilters(initialFilters)}>
              Сбросить фильтры
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <span role="status" className="text-sm text-slate-600">Найдено {invalidDates ? 0 : result?.total} из {result?.overall_total}</span>
            {pagination}
          </div>
        </section>
      )}

      <div className="space-y-4">
        {visible.length > 0 ? (
          visible.map((f) => (
            <article key={f.id} aria-labelledby={`feedback-ticket-${f.id}`} className="min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs [overflow-wrap:anywhere] sm:p-5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
                <span id={`feedback-ticket-${f.id}`} className="font-mono font-bold text-slate-800">
                  <span className="sr-only">Обращение </span>#POB-{String(f.id).padStart(6, "0")}
                </span>
                <time dateTime={f.created_date}>{createdAtFormat.format(new Date(f.created_date))}</time>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <span className="block break-words text-base font-bold text-slate-900">{f.subject}</span>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-slate-700 mt-1.5">
                    <span className="min-w-0 max-w-full break-all font-semibold">{f.name}</span>
                    {f.email ? <span className="flex min-w-0 max-w-full items-center gap-1.5 break-all"><Mail size={15} className="shrink-0" /> {f.email}</span> : null}
                    {f.phone ? <span className="flex items-center gap-1"><Phone size={15} /> {formatPhoneMask(f.phone)}</span> : null}
                    {f.order_id ? <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold">Заказ #{f.order_id}</span> : null}
                  </div>
                </div>

                <span
                  className={`min-w-20 rounded-lg px-3 py-1 text-center text-xs font-bold uppercase ${
                    f.status === "new"
                      ? "bg-rose-50 text-rose-700"
                      : f.status === "in_progress"
                      ? "bg-amber-50 text-amber-700"
                      : "bg-emerald-50 text-emerald-700"
                  }`}
                >
                  {f.status === "new" ? "Новое" : f.status === "in_progress" ? "В работе" : "Решено"}
                </span>
              </div>

              <div className="space-y-1.5 rounded-xl bg-slate-50 p-3.5">
                <h2 className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                  <MessageSquare size={14} aria-hidden="true" />
                  Сообщение покупателя
                </h2>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-900 [overflow-wrap:anywhere]">{f.message}</p>
              </div>
              {f.attachments?.length ? <div aria-label={`Фотографии обращения ${f.id}`} className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {f.attachments.map((attachment) => <AttachmentPreview key={attachment.id} feedbackId={f.id} attachment={attachment} />)}
              </div> : null}
              {f.replies?.map((reply) => (
                <div key={reply.id} className={`space-y-1.5 rounded-xl p-3.5 ${reply.from_support ? "bg-emerald-50" : "bg-slate-50"}`}>
                  <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-600">
                    <strong>{reply.from_support ? "Поддержка" : "Покупатель"}</strong>
                    <time dateTime={reply.created_date}>{createdAtFormat.format(new Date(reply.created_date))}</time>
                  </div>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-900 [overflow-wrap:anywhere]">{reply.message}</p>
                </div>
              ))}
              <label className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                Статус обращения
                <select
                  aria-label={`Статус обращения ${f.id}`}
                  value={pendingStatus?.id === f.id ? pendingStatus.status : f.status}
                  disabled={isPending}
                  onChange={(event) => void handleStatusChange(f.id, event.target.value as FeedbackItem["status"])}
                  className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm">
                  <option value="new">Новое</option><option value="in_progress">В работе</option><option value="resolved">Решено</option>
                </select>
              </label>

              {selectedId === f.id && f.status !== "resolved" ? (
                <div className="pt-3 border-t border-slate-100 space-y-3">
                  <textarea
                    className="w-full rounded-xl border border-slate-200 p-3 text-xs outline-none focus:border-emerald-500"
                    rows={3}
                    minLength={2}
                    maxLength={5000}
                    disabled={isPending}
                    aria-label="Ответ клиенту"
                    placeholder={f.can_reply_in_app ? "Ответ появится в обращении покупателя" : "Ответ будет отправлен на указанную почту"}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                  />
                  {f.can_reply_in_app && f.email ? (
                    <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700">
                      <input type="checkbox" checked={sendEmail} disabled={isPending} onChange={(event) => setSendEmail(event.target.checked)} />
                      Отправить копию на почту
                    </label>
                  ) : null}
                  {replyText && replyTooShort ? <p role="alert" className="text-xs text-rose-700">Введите не менее двух символов.</p> : null}
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button disabled={isPending} onClick={() => setSelectedId(null)} variant="secondary" className="min-h-11 px-3 text-xs">
                      Отмена
                    </Button>
                    <Button
                      onClick={() => handleReply(f.id)}
                      disabled={isPending || replyTooShort}
                      className="min-h-11 whitespace-normal px-3 text-xs gap-1.5"
                    >
                      <Send size={13} /> {isReplying ? "Отправка..." : "Отправить ответ"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex min-h-12 justify-end pt-1">
                  {f.status !== "resolved" ? (
                    <Button
                      onClick={() => { setErrorMessage(null); setReplyText(""); setSendEmail(!!f.email); setSelectedId(f.id); }}
                      disabled={isPending || (!f.email && !f.can_reply_in_app)}
                      title={!f.email && !f.can_reply_in_app ? "У обращения не указан email для ответа" : undefined}
                      variant="secondary"
                      className="min-h-11 whitespace-normal px-3 text-xs gap-1.5"
                    >
                      <MessageSquare size={13} /> {f.email || f.can_reply_in_app ? "Ответить клиенту" : "Почта для ответа не указана"}
                    </Button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 size={14} /> Обращение закрыто
                    </span>
                  )}
                </div>
              )}
            </article>
          ))
        ) : isLoading && !result ? null : (
          <div className="py-12 text-center text-xs text-slate-400">{ticket && !errorMessage ? "Обращение из уведомления недоступно." : (result?.overall_total ?? 0) > 0 ? "По выбранным фильтрам обращений нет" : errorMessage ? "Данные обращений недоступны" : "Обращений пока нет"}</div>
        )}
      </div>
      {pagination}
    </div>
  );
}
