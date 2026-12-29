"use client";

import { supportRequest } from "@/shared/api/supportSocket";

import { useEffect, useRef, useState } from "react";
import { ensureAccessToken, extractErrorMessage } from "@/shared/api";
import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";

export interface Thread {
  id: number;
  subject: string;
  message: string;
  status: string;
  replies: { id: number; message: string; from_support: boolean }[];
}

export function TicketThread({ initial, ticketId }: { initial?: Thread; ticketId: number }) {
  const [thread, setThread] = useState(initial);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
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
        <strong>{thread.status === "resolved" ? "Решено" : thread.status === "in_progress" ? "В работе" : "Обращение принято"}</strong>
        <button type="button" className="min-h-11 font-semibold text-emerald-700" onClick={refresh}>Обновить</button>
      </div>
      <div className="rounded-xl bg-emerald-50 p-3">
        <h2 className="font-bold">{thread.subject}</h2>
        <p className="mt-1 whitespace-pre-wrap text-sm">{thread.message}</p>
      </div>
      <div aria-live="polite" className="space-y-2">
        {thread.replies.map(reply => (
          <div key={reply.id} className={reply.from_support ? "mr-6 rounded-xl bg-slate-100 p-3" : "ml-6 rounded-xl bg-emerald-50 p-3"}>
            <strong className="text-xs">{reply.from_support ? "Поддержка" : "Вы"}</strong>
            <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{reply.message}</p>
          </div>
        ))}
      </div>
      <form className="space-y-2" onSubmit={async event => {
        event.preventDefault();
        if (sending || draft.trim().length < 2) return;
        ++sequence.current;
        setSending(true);
        setError("");
        try {
          const updated = await supportRequest<Thread>("reply", (await ensureAccessToken()) ?? "", { message: draft.trim() }, ticketId);
          setThread(current => current && current.replies.length > updated.replies.length ? current : updated);
          setDraft("");
          refresh();
        } catch (reason) {
          setError(extractErrorMessage(reason, "Не удалось отправить сообщение."));
        } finally {
          setSending(false);
        }
      }}>
        <label className="block text-sm font-medium">Сообщение поддержке
          <textarea className="mt-1 block w-full rounded-xl border border-slate-300 p-3 text-base" readOnly={sending}
            rows={2} maxLength={5000} value={draft} onChange={event => setDraft(event.target.value)} />
        </label>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        <button className="min-h-11 rounded-xl bg-emerald-700 px-4 font-semibold text-white disabled:opacity-50"
          disabled={sending || draft.trim().length < 2} type="submit">{sending ? "Отправляем…" : "Отправить"}</button>
      </form>
    </section>
  );
}
