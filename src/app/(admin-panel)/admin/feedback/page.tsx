"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { CheckCircle2, Mail, MessageSquare, Phone, Send } from "lucide-react";
import { adminApiClient, getAdminErrorMessage, getStoredAdminAccessToken } from "@/shared/api";
import { Button } from "@/shared/ui";
import { formatPhoneMask } from "@/shared/lib/format/phone";

const createdAtFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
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
}

interface FeedbackAttachmentInfo { id: number; filename: string; mime_type: string; size: number }

function AttachmentPreview({feedbackId, attachment}: {feedbackId: number; attachment: FeedbackAttachmentInfo}) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const open = async () => {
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
    <button type="button" disabled={pending} onClick={() => void open()} className="min-h-11 break-all text-left text-xs font-semibold text-emerald-700 underline disabled:opacity-50">{pending ? "Загрузка…" : `Открыть фото: ${attachment.filename}`}</button>
    {error ? <p role="alert" className="text-xs text-rose-700">{error}</p> : null}
    {url ? <div className="space-y-2">
      {/* Authenticated blob URLs keep private photos out of public media. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={`Вложение к обращению: ${attachment.filename}`} className="max-h-96 max-w-full rounded-lg object-contain" />
      <a href={url} download={attachment.filename} className="mr-4 text-xs text-emerald-700 underline">Скачать фотографию</a>
      <button type="button" onClick={() => setUrl(null)} className="min-h-11 text-xs text-slate-600 underline">Скрыть фотографию</button>
    </div> : null}
  </div>;
}

export default function AdminFeedbackPage() {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [feedbacks, setFeedbacks] = useState<FeedbackItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [replyText, setReplyText] = useState("");
  const [isPending, startTransition] = useTransition();
  const replyTooShort = Array.from(replyText.trim()).length < 2;

  const loadFeedback = useCallback(async (signal?: AbortSignal) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await adminApiClient.get<{ items: FeedbackItem[] }>("/api/admin/feedback", undefined, {
        Authorization: `Bearer ${token}`,
      }, signal);
      if (!signal?.aborted) setFeedbacks(data.items);
    } catch (error: unknown) {
      if (signal?.aborted) return;
      setFeedbacks([]);
      setErrorMessage(getAdminErrorMessage(error, "Не удалось загрузить обращения."));
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadFeedback(controller.signal);
    return () => controller.abort();
  }, [loadFeedback]);

  const handleReply = (feedbackId: number) => {
    const token = getStoredAdminAccessToken();
    if (!token || isPending || replyTooShort) return;

    setErrorMessage(null);
    startTransition(async () => {
      try {
        await adminApiClient.post(
          `/api/admin/feedback/${feedbackId}/reply`,
          { message: replyText.trim() },
          { Authorization: `Bearer ${token}` },
        );
        setReplyText("");
        setSelectedId(null);
        await loadFeedback();
      } catch (error: unknown) {
        setErrorMessage(getAdminErrorMessage(error, "Не удалось отправить ответ."));
      }
    });
  };

  const handleStatusChange = (feedbackId: number, status: FeedbackItem["status"]) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    setErrorMessage(null);
    startTransition(async () => {
      try {
        await adminApiClient.patch(`/api/admin/feedback/${feedbackId}/status`, { status }, { Authorization: `Bearer ${token}` });
        if (status === "resolved" && selectedId === feedbackId) {
          setSelectedId(null);
          setReplyText("");
        }
        await loadFeedback();
      } catch (error: unknown) {
        setErrorMessage(getAdminErrorMessage(error, "Не удалось изменить статус обращения."));
      }
    });
  };

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <div>
        <h1 className="text-2xl font-black text-slate-900">Обращения покупателей</h1>
        <p className="text-xs text-slate-500">Вопросы, отзывы и запросы в службу поддержки магазина</p>
      </div>

      {errorMessage ? <div role="alert" className="space-y-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700"><p>{errorMessage}</p><Button disabled={isLoading || isPending} variant="secondary" onClick={() => void loadFeedback()}>Повторить загрузку</Button></div> : null}
      {isLoading ? <p role="status" className="text-sm text-slate-500">Загрузка обращений…</p> : null}

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs divide-y divide-slate-100">
        {feedbacks.length > 0 ? (
          feedbacks.map((f) => (
            <article key={f.id} aria-labelledby={`feedback-ticket-${f.id}`} className="min-w-0 space-y-3 p-4 [overflow-wrap:anywhere] sm:p-5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                <span id={`feedback-ticket-${f.id}`} className="font-mono font-semibold">
                  <span className="sr-only">Обращение </span>#POB-{String(f.id).padStart(6, "0")}
                </span>
                <time dateTime={f.created_date}>{createdAtFormat.format(new Date(f.created_date))}</time>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <span className="block break-all text-sm font-bold text-slate-900">{f.subject}</span>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-1">
                    <span className="min-w-0 max-w-full break-all">{f.name}</span>
                    {f.email ? <span className="flex min-w-0 max-w-full items-start gap-1 break-all"><Mail size={12} className="shrink-0" /> {f.email}</span> : null}
                    {f.phone ? <span className="flex items-center gap-1"><Phone size={12} /> {formatPhoneMask(f.phone)}</span> : null}
                    {f.order_id ? <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold">Заказ #{f.order_id}</span> : null}
                  </div>
                </div>

                <span
                  className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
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

              <p className="text-xs text-slate-700 bg-slate-50 p-3.5 rounded-xl leading-relaxed break-all whitespace-pre-wrap">{f.message}</p>
              {f.attachments?.length ? <div aria-label={`Фотографии обращения ${f.id}`} className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {f.attachments.map((attachment) => <AttachmentPreview key={attachment.id} feedbackId={f.id} attachment={attachment} />)}
              </div> : null}
              <label className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                Статус обращения
                <select aria-label={`Статус обращения ${f.id}`} value={f.status} disabled={isPending}
                  onChange={(event) => handleStatusChange(f.id, event.target.value as FeedbackItem["status"])}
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
                    placeholder="Напишите ответ клиенту (будет отправлен на указанный email)..."
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                  />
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
                      <Send size={13} /> {isPending ? "Отправка..." : "Отправить ответ"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex justify-end pt-1">
                  {f.status !== "resolved" ? (
                    <Button
                      onClick={() => { setErrorMessage(null); setReplyText(""); setSelectedId(f.id); }}
                      disabled={isPending || !f.email}
                      title={!f.email ? "У обращения не указан email для ответа" : undefined}
                      variant="secondary"
                      className="min-h-11 whitespace-normal px-3 text-xs gap-1.5"
                    >
                      <MessageSquare size={13} /> {f.email ? "Ответить клиенту" : "Почта для ответа не указана"}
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
        ) : (
          <div className="py-12 text-center text-xs text-slate-400">{isLoading ? "Загружаем обращения…" : errorMessage ? "Данные обращений недоступны" : "Обращений пока нет"}</div>
        )}
      </div>
    </div>
  );
}
