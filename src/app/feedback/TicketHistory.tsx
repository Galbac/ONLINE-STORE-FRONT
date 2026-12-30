"use client";

import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, MessageCircleMore, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { ensureAccessToken, extractErrorMessage } from "@/shared/api";
import { supportRequest } from "@/shared/api/supportSocket";
import { ROUTES } from "@/shared/config";
import { accessTokenOwner } from "@/shared/lib/auth-token";
import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { getStoredAccessToken } from "@/shared/ui";
import { ticketStatus, type Thread } from "./TicketThread";

interface HistoryPage {
  items: Thread[];
  pages: number;
}

const timestamp = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});

const pageHref = (page: number) => ROUTES.FEEDBACK_HISTORY + (page > 1 ? "&page=" + page : "");

export function TicketHistory({ owner, page }: { owner: string; page: number }) {
  const [result, setResult] = useState<HistoryPage>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(value => value + 1);
  useLiveReload("support", refresh);

  useEffect(() => {
    let current = true;
    const load = async () => {
      const token = await ensureAccessToken();
      if (!current || !token || accessTokenOwner(token) !== owner) return;
      const data = await supportRequest<HistoryPage>("list", token, { page, limit: 10 });
      if (current && accessTokenOwner(getStoredAccessToken()) === owner) {
        setResult(data);
        setError("");
      }
    };
    load().catch(reason => {
      if (current) setError(extractErrorMessage(reason, "Не удалось обновить обращения."));
    });
    return () => { current = false; };
  }, [owner, page, revision]);

  return (
    <main className="min-h-[65vh] bg-slate-50/50 [overflow-wrap:anywhere]">
      <div className="mx-auto max-w-2xl space-y-4 px-4 pt-4 pb-24 sm:pt-8">
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <Link href={ROUTES.PROFILE} prefetch={false} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-slate-600 hover:text-emerald-800">
            <ArrowLeft size={18} aria-hidden /> В профиль
          </Link>
          <Link href={ROUTES.FEEDBACK} prefetch={false} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 text-sm font-bold text-white hover:bg-emerald-800">
            <Plus size={18} aria-hidden /> Написать
          </Link>
        </div>
        <h1 className="text-2xl font-black text-slate-900 sm:text-3xl">Мои обращения</h1>
        {error ? (
          <div role="alert" className="rounded-2xl bg-rose-50 px-4 pt-4 text-sm text-rose-800">
            <p>{error}</p>
            <button type="button" className="min-h-11 font-bold" onClick={() => { setError(""); refresh(); }}>Повторить</button>
          </div>
        ) : !result && <p role="status">Загружаем обращения…</p>}
        {result && (result.items.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white px-4 py-12 text-center">
            <MessageCircleMore aria-hidden className="mx-auto mb-4 text-emerald-700" size={40} />
            {page > 1 ? (
              <Link href={pageHref(1)} prefetch={false} className="inline-flex min-h-11 items-center font-bold text-emerald-700">
                К последним обращениям
              </Link>
            ) : (
              <>
                <h2 className="text-lg font-bold">Обращений пока нет</h2>
                <p className="mt-1 text-sm text-slate-600">Здесь будут ваши вопросы и ответы поддержки.</p>
              </>
            )}
          </div>
        ) : (
          <>
            <ul className="space-y-3">
              {result.items.map(ticket => {
                const last = ticket.replies.at(-1);
                const when = last?.created_date ?? ticket.created_date;
                const date = new Date(when);
                const order = ticket.order_id && ticket.order_number;
                const subject = ticket.subject.trim();
                const generic = !subject || /^(другое|другой вопрос)$/i.test(subject);
                return (
                  <li key={ticket.id}>
                    <Link
                      href={ROUTES.FEEDBACK + "?ticket=" + ticket.id + (page > 1 ? "&page=" + page : "")}
                      prefetch={false}
                      className="group block space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-emerald-300 focus-visible:outline-emerald-700"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs font-semibold text-slate-600">
                        <span>#POB-{String(ticket.id).padStart(6, "0")}</span>
                        <span className={ticket.status === "resolved" ? "rounded-full bg-slate-100 px-2.5 py-1" : "rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800"}>
                          {ticketStatus(ticket.status)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          {(!generic || !order) && <h2 className="line-clamp-2 font-bold text-slate-900">{generic ? "Вопрос в магазин" : subject}</h2>}
                          {order ? <p className={generic ? "font-bold text-slate-900" : "text-sm font-semibold text-emerald-800"}>Заказ {order}</p> : null}
                        </div>
                        <ChevronRight aria-hidden className="shrink-0 text-slate-400 group-hover:text-emerald-700" size={18} />
                      </div>
                      <p className="line-clamp-2 text-sm text-slate-700">
                        <span className="font-semibold">{last?.from_support ? "Поддержка" : "Вы"} · </span>
                        {last ? last.message || ((last.attachments?.length ?? 0) > 1
                          ? `Фотографии · ${last.attachments?.length}` : "Фотография") : ticket.message}
                      </p>
                      {Number.isFinite(date.getTime()) && <time className="block text-xs text-slate-500" dateTime={when}>{timestamp.format(date)}</time>}
                    </Link>
                  </li>
                );
              })}
            </ul>
            {result.pages > 1 && (
              <nav aria-label="Страницы обращений" className="flex items-center justify-between gap-3 text-sm font-semibold text-emerald-800">
                {page > 1 ? <Link href={pageHref(page - 1)} prefetch={false} className="inline-flex min-h-11 items-center"><ChevronLeft aria-hidden size={18} /> Назад</Link> : <span />}
                <span className="text-slate-600">{page} из {result.pages}</span>
                {page < result.pages ? <Link href={pageHref(page + 1)} prefetch={false} className="inline-flex min-h-11 items-center">Далее <ChevronRight aria-hidden size={18} /></Link> : <span />}
              </nav>
            )}
          </>
        ))}
      </div>
    </main>
  );
}
