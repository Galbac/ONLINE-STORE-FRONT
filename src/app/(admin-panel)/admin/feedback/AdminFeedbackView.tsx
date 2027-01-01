"use client";

import Link from "next/link";
import { ROUTES } from "@/shared/config";
import { supportRequest } from "@/shared/api/supportSocket";

import { useLatestReply } from "@/shared/lib/hooks/useLatestReply";
import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { Pagination, useListPagination, useListRequest } from "@/shared/ui/pagination";
import { useCallback, useState, useTransition } from "react";
import { STATUS_OPTIONS, initialFilters, readFilters, feedbackParams } from "./filters";
import { ReplyPhotos, useReplyPhotos } from "@/shared/ui/ReplyPhotos";
import { FeedbackPhotos, type FeedbackAttachmentInfo } from "@/shared/ui/FeedbackPhoto";
import { ArrowUpRight, CheckCircle2, LoaderCircle, Mail, MessageSquare, Phone, Send } from "lucide-react";
import { getAdminErrorMessage, getStoredAdminAccessToken } from "@/shared/api";
import { Button } from "@/shared/ui";
import { formatPhoneMask } from "@/shared/lib/format/phone";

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
  order_number?: string | null;
  status: "new" | "in_progress" | "resolved";
  created_date: string;
  attachments: FeedbackAttachmentInfo[];
  can_reply_in_app?: boolean;
  replies?: { id: number; message: string; created_date: string; from_support: boolean; attachments?: FeedbackAttachmentInfo[] }[];
}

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

export default function AdminFeedbackView({ ticket, canReadOrders }: { ticket: number | undefined; canReadOrders: boolean }) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [result, setResult] = useState<FeedbackPage | null>(null);
  const [revision, setRevision] = useState(0);
  useLiveReload("staff-support", () => setRevision(value => value + 1));
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [replyText, setReplyText] = useState("");
  const photos = useReplyPhotos();
  const [sendError, setSendError] = useState("");
  const [sendEmail, setSendEmail] = useState(true);
  const [isReplying, startTransition] = useTransition();
  const [pendingStatus, setPendingStatus] = useState<Pick<FeedbackItem, "id" | "status"> | null>(null);
  const isPending = isReplying || pendingStatus !== null || photos.busy;
  const replyTooShort = !photos.attached && Array.from(replyText.trim()).length < 2;

  const { page, setPage, limit, changeLimit, searchParams } = useListPagination();
  const [filters, setFilters] = useState<typeof initialFilters>(() => ticket ? initialFilters : readFilters(searchParams));
  const [editingDates, setEditingDates] = useState(false);
  const invalidDates = Boolean(filters.from && filters.to && filters.from > filters.to);
  const visible = invalidDates ? [] : result?.items ?? [];
  const thread = ticket ? visible.find(f => f.id === ticket) : undefined;
  const last = thread?.replies?.at(-1);
  const { latest, composer } = useLatestReply<HTMLDivElement>(thread ? last?.id ?? null : undefined, sendError);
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

  const resetReply = () => {
    setSelectedId(null);
    setReplyText("");
    setSendError("");
    photos.clear();
  };

  const handleReply = (feedbackId: number) => {
    const token = getStoredAdminAccessToken();
    if (!token || isPending || replyTooShort) return;

    setErrorMessage(null);
    setSendError("");
    startTransition(async () => {
      try {
        const email = sendEmail && !photos.attached;
        const updated = await supportRequest<FeedbackItem>(
          "staff_reply", token, { ...photos.payload(replyText, email), send_email: email }, feedbackId,
        );
        applyStatus(updated);
        resetReply();
      } catch (error: unknown) {
        setSendError(getAdminErrorMessage(error, "Не удалось отправить ответ."));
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
        resetReply();
      }
    } catch (error: unknown) {
      setErrorMessage(getAdminErrorMessage(error, "Не удалось изменить статус обращения."));
    } finally {
      setPendingStatus(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="shift-list-head">
        <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Обращения покупателей</h1>
        <p className="hidden lg:block text-xs text-slate-500">Вопросы, отзывы и запросы в службу поддержки магазина</p>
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
                placeholder="Заказ, клиент или текст"
                title="Номер обращения или заказа, имя, почта, телефон или текст переписки"
                onChange={(event) => changeFilters({ search: event.target.value })} />
            </label>
            <details className="sm:col-span-2 xl:col-span-3" open={invalidDates || undefined}>
              <summary className="cursor-pointer py-3 text-sm text-accent-primary">
                Тема и даты {filters.subject || filters.from || filters.to ? "· Фильтр включён" : ""}
              </summary>
              <div className="grid gap-3 sm:grid-cols-3" onFocus={() => setEditingDates(true)} onBlur={() => setEditingDates(false)}>
            <label className="min-w-0">
              Тема обращения
              <select className={fieldClass} value={filters.subject} onChange={(event) => changeFilters({ subject: event.target.value })}>
                <option value="">Все темы</option>
                {result?.subjects.map((subject) => <option key={subject} value={subject}>{subject}</option>)}
              </select>
            </label>
            <label className="min-w-0">
              Дата с
              <input type="date" className={fieldClass} value={filters.from} max={filters.to} aria-invalid={!editingDates && invalidDates}
                onChange={(event) => changeFilters({ from: event.target.value })} />
            </label>
            <label className="min-w-0">
              Дата по
              <input type="date" className={fieldClass} value={filters.to} min={filters.from} aria-invalid={!editingDates && invalidDates}
                onChange={(event) => changeFilters({ to: event.target.value })} />
            </label>
              </div>
            </details>
          </div>
          {!editingDates && invalidDates && <p role="alert" className="text-sm text-rose-700">Дата начала должна быть не позже даты окончания.</p>}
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
                    {f.order_id && f.order_number && canReadOrders ? (
                      <Link href={ROUTES.ADMIN_ORDER(f.order_id)} prefetch={false} target="_blank" rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 font-bold text-emerald-800 hover:bg-emerald-100">
                        <span>Открыть заказ <span className="inline-block [overflow-wrap:anywhere]">{f.order_number}</span></span> <ArrowUpRight aria-hidden className="shrink-0" size={16} />
                        <span className="sr-only">в новой вкладке</span>
                      </Link>
                    ) : f.order_id ? (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold">
                        {f.order_number ? `Заказ ${f.order_number}` : `Покупатель указал №${f.order_id}`}
                      </span>
                    ) : null}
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

              <div ref={f === thread && !last ? latest : undefined} className="space-y-1.5 rounded-xl bg-slate-50 p-3.5">
                <h2 className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                  <MessageSquare size={14} aria-hidden="true" />
                  Сообщение покупателя
                </h2>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-900 [overflow-wrap:anywhere]">{f.message}</p>
                <FeedbackPhotos feedbackId={f.id} scope="admin" attachments={f.attachments} />
              </div>
              {f.replies?.map((reply) => (
                <div key={reply.id} ref={reply === last ? latest : undefined}
                  className={`scroll-my-24 space-y-1.5 rounded-xl p-3.5 ${reply.from_support ? "bg-emerald-50" : "bg-slate-50"}`}>
                  <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-600">
                    <strong>{reply.from_support ? "Поддержка" : "Покупатель"}</strong>
                    <time dateTime={reply.created_date}>{createdAtFormat.format(new Date(reply.created_date))}</time>
                  </div>
                  {reply.message && <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-900 [overflow-wrap:anywhere]">{reply.message}</p>}
                  <FeedbackPhotos feedbackId={f.id} scope="admin" attachments={reply.attachments} />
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
                <div ref={composer} className="scroll-mb-[calc(6rem+var(--sab))] pt-3 border-t border-slate-100 space-y-3">
                  <textarea
                    className="w-full scroll-mb-24 rounded-xl border border-slate-200 p-3 text-base outline-none focus:border-emerald-500 sm:text-sm"
                    rows={3}
                    minLength={photos.attached ? 0 : 2}
                    maxLength={5000}
                    disabled={isPending}
                    aria-label="Ответ клиенту"
                    placeholder={photos.attached ? "Подпись к фото" : f.can_reply_in_app ? "Ответ появится в обращении покупателя" : "Ответ будет отправлен на указанную почту"}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                  />
                  {f.can_reply_in_app && <ReplyPhotos photos={photos} disabled={isPending} />}
                  {f.can_reply_in_app && f.email && !photos.attached ? (
                    <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700">
                      <input type="checkbox" checked={sendEmail} disabled={isPending} onChange={(event) => setSendEmail(event.target.checked)} />
                      Отправить копию на почту
                    </label>
                  ) : null}
                  <p className="text-xs text-slate-600">
                    {photos.attached ? "Фотографии останутся в чате. Копия на почту не отправится." : f.can_reply_in_app
                      ? sendEmail ? "Ответ придёт в приложение и на почту." : "Ответ придёт в приложение."
                      : "Ответ придёт на почту."} Обращение закроется.
                  </p>
                  {sendError && <p role="alert" className="text-sm text-rose-700">{sendError}</p>}
                  {replyText && replyTooShort ? <p role="alert" className="text-xs text-rose-700">Введите не менее двух символов.</p> : null}
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button disabled={isPending} onClick={resetReply} variant="secondary" className="min-h-11 px-3 text-xs">
                      Отмена
                    </Button>
                    <Button
                      onClick={() => handleReply(f.id)}
                      disabled={isPending || replyTooShort}
                      aria-busy={isReplying}
                      className="min-h-11 whitespace-normal px-3 text-xs gap-1.5 max-sm:size-12 max-sm:rounded-full max-sm:px-0"
                    >
                      {isReplying ? <LoaderCircle aria-hidden size={22} className="motion-safe:animate-spin sm:size-4" /> : <Send aria-hidden size={22} className="sm:size-4" />}
                      <span className="max-sm:sr-only">{isReplying ? "Отправка..." : "Отправить ответ"}</span>
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex min-h-12 justify-end pt-1">
                  {f.status !== "resolved" ? (
                    <Button
                      onClick={() => { setErrorMessage(null); resetReply(); setSendEmail(!f.can_reply_in_app && !!f.email); setSelectedId(f.id); }}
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
