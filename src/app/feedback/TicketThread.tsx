"use client";

import Link from "next/link";
import { ROUTES } from "@/shared/config";
import { ArrowUpRight, LoaderCircle, Send } from "lucide-react";
import { FeedbackPhotos, type FeedbackAttachmentInfo } from "@/shared/ui/FeedbackPhoto";
import { ReplyPhotos, useReplyPhotos } from "@/shared/ui/ReplyPhotos";
import { supportRequest } from "@/shared/api/supportSocket";

import { useEffect, useRef, useState } from "react";
import { ensureAccessToken, extractErrorMessage } from "@/shared/api";
import { useLatestReply } from "@/shared/lib/hooks/useLatestReply";
import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";

export interface Thread {
  id: number;
  subject: string;
  created_date: string;
  order_id?: number | null;
  order_number?: string | null;
  message: string;
  attachments?: FeedbackAttachmentInfo[];
  status: string;
  replies: { id: number; message: string; from_support: boolean; created_date: string; attachments?: FeedbackAttachmentInfo[] }[];
}

export function ticketStatus(status: string) {
  return status === "resolved" ? "Решено" : status === "in_progress" ? "В работе" : "Обращение принято";
}

export function TicketThread({ initial, ticketId }: { initial?: Thread; ticketId: number }) {
  const [thread, setThread] = useState(initial);
  const last = thread?.replies.at(-1);
  const [draft, setDraft] = useState("");
  const photos = useReplyPhotos();
  const [sendError, setSendError] = useState("");
  const { latest, composer } = useLatestReply<HTMLFormElement>(thread ? last?.id ?? null : undefined, sendError);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const canSend = !sending && !photos.busy && (photos.attached || Array.from(draft.trim()).length >= 2);
  const [revision, setRevision] = useState(0);
  const sequence = useRef(0);
  const refresh = () => setRevision(n => n + 1);
  useLiveReload("support", refresh);

  useEffect(() => {
    const controller = new AbortController();
    const id = ++sequence.current;
    ensureAccessToken().then(token => supportRequest<Thread>("thread", token ?? "", {}, ticketId))
      .then(data => {
        if (!controller.signal.aborted && sequence.current === id) { setThread(data); setError(""); }
      })
      .catch(reason => {
        if (!controller.signal.aborted && sequence.current === id) setError(extractErrorMessage(reason, "Не удалось обновить переписку."));
      });
    return () => controller.abort();
  }, [ticketId, revision]);

  if (!thread) return error ? (
    <div role="alert">
      <p>{error}</p>
      <button type="button" className="text-accent-primary min-h-11 font-bold" onClick={() => { setError(""); refresh(); }}>Повторить</button>
    </div>
  ) : <p role="status">Загружаем переписку…</p>;

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 p-4" aria-label="Переписка с поддержкой">
      <div className="flex items-center justify-between gap-2 text-sm">
        <strong className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-800">{ticketStatus(thread.status)}</strong>
        {error && <button type="button" className="min-h-11 font-semibold text-emerald-700" onClick={refresh}>Повторить</button>}
      </div>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {thread.order_id && thread.order_number ? (
        <Link href={ROUTES.PROFILE_ORDER(thread.order_id)} prefetch={false} target="_blank" rel="noopener noreferrer"
          className="flex min-h-11 items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800 hover:bg-emerald-100">
          <span>Открыть заказ <span className="inline-block [overflow-wrap:anywhere]">{thread.order_number}</span></span> <ArrowUpRight aria-hidden className="shrink-0" size={18} />
          <span className="sr-only">в новой вкладке</span>
        </Link>
      ) : null}
      <div ref={last ? undefined : latest} className="rounded-xl bg-emerald-50 p-3">
        <h2 className="font-bold">{thread.subject}</h2>
        <p className="mt-1 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{thread.message}</p>
        <FeedbackPhotos scope="profile" feedbackId={thread.id} attachments={thread.attachments} />
      </div>
      <div aria-live="polite" className="space-y-2">
        {thread.replies.map(reply => (
          <div key={reply.id} ref={reply === last ? latest : undefined}
            className={`scroll-my-24 rounded-xl p-3 ${reply.from_support ? "mr-6 bg-slate-100" : "ml-6 bg-emerald-50"}`}>
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-600">
              <strong>{reply.from_support ? "Поддержка" : "Вы"}</strong>
              <time dateTime={reply.created_date}>{new Date(reply.created_date).toLocaleString("ru-RU", {
                day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
              })}</time>
            </div>
            {reply.message && <p className="mt-1 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{reply.message}</p>}
            <FeedbackPhotos scope="profile" feedbackId={thread.id} attachments={reply.attachments} />
          </div>
        ))}
      </div>
      <form ref={composer} className="scroll-mb-[calc(6rem+var(--sab))] space-y-2" onSubmit={async event => {
        event.preventDefault();
        if (!canSend) return;
        ++sequence.current;
        setSending(true);
        setSendError("");
        try {
          const updated = await supportRequest<Thread>("reply", (await ensureAccessToken()) ?? "", photos.payload(draft), ticketId);
          setThread(current => current && current.replies.length > updated.replies.length ? current : updated);
          setDraft("");
          photos.clear();
          refresh();
        } catch (reason) {
          setSendError(extractErrorMessage(reason, "Не удалось отправить сообщение."));
        } finally {
          setSending(false);
        }
      }}>
        <label className="block text-sm font-medium">Сообщение поддержке
          <textarea className="mt-1 block w-full scroll-mb-24 rounded-xl border border-slate-300 p-3 text-base" readOnly={sending}
            placeholder={photos.attached ? "Подпись к фото" : "Напишите сообщение"} rows={2} maxLength={5000} value={draft} onChange={event => setDraft(event.target.value)} />
        </label>
        {thread.status === "resolved" && (
          <p className="text-sm text-slate-600">Если остались вопросы, напишите здесь. Сотрудник снова увидит обращение.</p>
        )}
        {sendError && <p role="alert" className="text-sm text-rose-700">{sendError}</p>}
        <div className="flex flex-wrap items-end justify-between gap-2">
          <ReplyPhotos photos={photos} disabled={sending} />
          <button
            className="ml-auto inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 font-semibold text-white disabled:opacity-50 max-sm:size-12 max-sm:rounded-full max-sm:px-0"
            disabled={!canSend} type="submit" aria-busy={sending}>
            {sending ? <LoaderCircle aria-hidden size={22} className="motion-safe:animate-spin sm:size-4" /> : <Send aria-hidden size={22} className="sm:size-4" />}
            <span className="max-sm:sr-only">{sending ? "Отправляем…" : "Отправить"}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
