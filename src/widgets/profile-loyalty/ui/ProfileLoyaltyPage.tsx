"use client";

import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Copy, Send, Share2, Sparkles } from "lucide-react";
import { apiClient, extractErrorMessage } from "@/shared/api";
import { ensureAccessToken } from "@/shared/api/client";
import { ROUTES } from "@/shared/config";
import { Button, Container, Pagination, getStoredAccessToken } from "@/shared/ui";
import { useListPagination } from "@/shared/ui/pagination";
import { Footer } from "@/widgets/footer";
import { useDynamicStoreInfo } from "@/entities/settings";

const pointForms = new Intl.PluralRules("ru-RU");
const pointLabel = (n: number) => {
  const form = pointForms.select(n);
  return form === "one" ? "бонус" : form === "few" ? "бонуса" : "бонусов";
};

interface LoyaltyTransaction {
  id: number;
  amount: number;
  transaction_type: string;
  description: string;
  order_id?: number | null;
  created_date: string;
}

interface LoyaltyResponse {
  balance: number;
  level: string;
  cashback_percent: number;
  transactions: LoyaltyTransaction[];
  page: number;
  pages: number;
  limit: number;
}

interface TelegramConnectResponse {
  connect_url: string;
  is_connected: boolean;
  expires_in_seconds: number;
}

const getTelegramStatus = (token: string) =>
  apiClient.get<{ is_connected: boolean }>("/api/profile/telegram/status", undefined, {
    Authorization: `Bearer ${token}`,
  });

export const ProfileLoyaltyPage = () => {
  const { settings } = useDynamicStoreInfo();
  const [loyalty, setLoyalty] = useState<LoyaltyResponse | null>(null);
  const [tgConnected, setTgConnected] = useState<boolean | null>(null);
  const [telegramLink, setTelegramLink] = useState<TelegramConnectResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [referral, setReferral] = useState<{ code: string; link: string; reward_amount: number } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isCopying, setIsCopying] = useState(false);
  const programDisabled = settings?.loyalty_program_enabled === false || loyalty?.cashback_percent === 0;

  useEffect(() => () => {
    if (copyTimer.current !== null) clearTimeout(copyTimer.current);
  }, []);

  const { page, setPage, limit, changeLimit } = useListPagination();
  const [retry, setRetry] = useState(0);
  useLiveReload("loyalty coupons", () => setRetry(value => value + 1));
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [direction, setDirection] = useState<"all" | "credit" | "debit">("all");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const loadHistory = async () => {
      setLoadingHistory(true);
      setHistoryFailed(false);
      setErrorMessage(null);
      try {
        const token = await ensureAccessToken();
        if (!token || signal.aborted) return;
        const data = await apiClient.get<LoyaltyResponse>("/api/profile/loyalty", { page, limit, direction }, {
          Authorization: `Bearer ${token}`,
        }, { signal });
        if (signal.aborted) return;
        if (page > Math.max(1, data.pages)) setPage(Math.max(1, data.pages));
        else setLoyalty(data);
      } catch (error: unknown) {
        if (!signal.aborted) {
          setHistoryFailed(true);
          setErrorMessage(extractErrorMessage(error, "Не удалось загрузить бонусный счёт."));
        }
      } finally {
        if (!signal.aborted) setLoadingHistory(false);
      }
    };
    void loadHistory();
    return () => controller.abort();
  }, [page, limit, setPage, retry, direction]);

  useEffect(() => {
    let active = true;
    const loadProfile = async () => {
      const token = await ensureAccessToken();
      if (!token || !active) return;
      const [tgStatus, refData] = await Promise.all([
        getTelegramStatus(token).catch(() => null),
        apiClient.get<{ code: string; link: string; reward_amount: number }>("/api/profile/referral", undefined, {
          Authorization: `Bearer ${token}`,
        }).catch(() => null),
      ]);
      if (!active) return;
      setTgConnected(tgStatus?.is_connected ?? null);
      setReferral(refData);
    };
    void loadProfile().catch(() => undefined);
    return () => { active = false; };
  }, [retry]);

  useEffect(() => {
    if (!telegramLink) return;
    let active = true;
    let checking = false;
    const refresh = async () => {
      const token = getStoredAccessToken();
      if (!token || checking || document.hidden) return;
      checking = true;
      const status = await getTelegramStatus(token).catch(() => null);
      checking = false;
      if (!active || token !== getStoredAccessToken()) return;
      setTgConnected(status?.is_connected ?? null);
      if (status?.is_connected) setTelegramLink(null);
    };
    const timer = window.setTimeout(() => setTelegramLink(null), telegramLink.expires_in_seconds * 1000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [telegramLink]);

  const handleConnectTelegram = () => {
    const token = getStoredAccessToken();
    if (!token) return;

    startTransition(async () => {
      try {
        setErrorMessage(null);
        const res = await apiClient.post<unknown, TelegramConnectResponse>(
          "/api/profile/telegram/connect",
          {},
          { Authorization: `Bearer ${token}` },
        );
        if (res.is_connected) {
          setTgConnected(true);
          setTelegramLink(null);
        } else if (res.connect_url.startsWith("https://t.me/")) {
          setTelegramLink(res);
          window.open(res.connect_url, "_blank", "noopener,noreferrer");
        } else {
          setErrorMessage("Не удалось получить ссылку на Telegram. Попробуйте ещё раз.");
        }
      } catch (error: unknown) {
        setErrorMessage(extractErrorMessage(error, "Не удалось подключить Telegram"));
      }
    });
  };

  if (!loyalty) {
    return <main className="min-h-[70vh] py-10"><Container>
      <h1 className="text-2xl font-bold">Бонусная программа</h1>
      {errorMessage ? <><p role="alert" className="mt-4 text-error">{errorMessage}</p>
        <Button className="mt-4" onClick={() => setRetry(value => value + 1)}>Повторить загрузку</Button></>
        : <p role="status" className="sr-only">Загружаем бонусный счёт…</p>}
    </Container></main>;
  }

  return (
    <>
      <main className="min-h-[70vh] py-8 bg-slate-50/50">
        <Container className="max-w-4xl space-y-6">
          {errorMessage && <p role="alert" className="text-error">{errorMessage}</p>}
          <div className="flex items-center gap-4">
            <Link
              href={ROUTES.PROFILE}
              aria-label="Вернуться в профиль"
              className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-emerald-700 shadow-xs"
            >
              <ArrowLeft size={18} />
            </Link>
            <div>
              <h1 className="text-2xl sm:text-3xl font-black text-slate-900">Программа лояльности</h1>
              <p className="text-xs text-slate-500">{programDisabled ? "Начисление и списание временно отключены. Баланс и история сохранены." : "Копите бонусы за каждый заказ и оплачивайте ими покупки"}</p>
            </div>
          </div>

          {/* Balance Card */}
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-950 via-teal-900 to-slate-950 p-5 sm:p-8 text-white shadow-xl">
            <div className="pointer-events-none absolute -top-12 -right-12 size-64 rounded-full bg-emerald-500/20 blur-2xl" />
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-6">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-800/60 px-3 py-1 text-xs font-semibold text-emerald-300 border border-emerald-400/20">
                  <Sparkles size={13} className="text-emerald-400" />
                  Уровень «{loyalty?.level ?? "Базовый"}»
                </span>
                <div className="mt-4 flex items-baseline gap-2">
                  <span className="text-4xl sm:text-5xl font-black tracking-tight text-white">
                    {loyalty?.balance ?? 0}
                  </span>
                  <span className="text-xl font-bold text-emerald-300">{pointLabel(loyalty.balance)}</span>
                </div>
                <p className="mt-2 text-xs text-slate-300">{programDisabled ? "Бонусы сохраняются на счёте до возобновления программы." : "1 бонус = 1 ₽ скидки. Бонусами можно оплатить только товары. После всех скидок за них нужно заплатить минимум 1 ₽."}</p>
                {!programDisabled && (
                  <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-200">
                    Кешбэк начисляем с суммы к оплате, включая доставку. Округляем вниз до целого бонуса.
                  </p>
                )}
              </div>

              <div className="rounded-2xl bg-white/10 p-5 backdrop-blur-md border border-white/10 text-center">
                <span className="block text-2xl font-black text-emerald-400">{programDisabled ? 0 : loyalty?.cashback_percent ?? 0}%</span>
                <span className="mt-0.5 block text-xs font-medium text-slate-300">{programDisabled ? "Начисление приостановлено" : "Кешбэк на заказы"}</span>
              </div>
            </div>
          </div>

          {/* Telegram notifications widget */}
          <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <span className="flex size-12 items-center justify-center rounded-2xl bg-sky-50 text-sky-600">
                <Send size={22} />
              </span>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Уведомления о заказах в Telegram</h2>
                <p className="text-xs text-slate-500">
                  {tgConnected === null
                    ? "Не удалось проверить подключение Telegram. Попробуйте ещё раз."
                    : tgConnected
                    ? "Ваш Telegram привязан. Мы отправляем статусы доставки прямо в мессенджер."
                    : "Подключите Telegram, чтобы узнать, когда курьер выедет к вам."}
                </p>
              </div>
            </div>

            {tgConnected ? (
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-700">
                <CheckCircle2 size={16} />
                Подключено
              </span>
            ) : telegramLink ? (
              <p role="status" className="text-sm text-slate-700">
                <a className="font-semibold text-sky-800 underline underline-offset-2" href={telegramLink.connect_url}
                  target="_blank" rel="noopener noreferrer">Откройте Telegram</a> и нажмите «Запустить». Затем вернитесь в магазин.
              </p>
            ) : (
              <Button onClick={handleConnectTelegram} disabled={isPending} className="gap-2">
                <Send size={15} />
                {tgConnected === null ? "Повторить" : "Подключить бота"}
              </Button>
            )}
          </div>

          {/* Referral card */}
          {referral && (
            <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm flex flex-wrap items-center justify-between gap-6">
              <div className="flex items-center gap-4">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-purple-50 text-purple-600">
                  <Share2 size={22} />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">{referral.reward_amount > 0 ? `Пригласите друга — получите ${referral.reward_amount} бонусов` : "Поделиться магазином"}</h2>
                  <p className="text-xs text-slate-500">
                    {referral.reward_amount > 0 ? `Вы получите ${referral.reward_amount} бонусов после доставки заказа друга.` : "Отправьте ссылку на магазин друзьям."}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="rounded-xl bg-slate-100 px-3.5 py-2 font-mono text-xs font-bold text-slate-800">
                  {referral.reward_amount > 0 ? referral.code : "Ссылка на магазин"}
                </span>
                <Button
                  disabled={isCopying}
                  onClick={async () => {
                    setIsCopying(true);
                    setCopied(false);
                    if (copyTimer.current !== null) clearTimeout(copyTimer.current);
                    try {
                      const link = referral.reward_amount > 0 ? new URL(referral.link, window.location.origin).href : window.location.origin;
                      await navigator.clipboard.writeText(link);
                      setCopied(true);
                      copyTimer.current = setTimeout(() => setCopied(false), 2000);
                    } catch {
                      setErrorMessage("Не удалось скопировать ссылку. Проверьте доступ браузера к буферу обмена.");
                    } finally { setIsCopying(false); }
                  }}
                  variant="secondary"
                  className="h-9 px-3 text-xs gap-1.5"
                >
                  <Copy size={13} /> {copied ? "Скопировано!" : "Скопировать ссылку"}
                </Button>
              </div>
            </div>
          )}

          {/* Transactions history */}
          <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8">
            <h2 id="transactions" className="scroll-mt-48 text-lg font-extrabold text-slate-900 mb-6">История операций</h2>
            <div role="group" aria-label="Вид операции" className="mb-4 flex flex-wrap gap-2">
              {([["all", "Все"], ["credit", "Пополнения"], ["debit", "Списания"]] as const).map(([key, title]) => (
                <button key={key} type="button" aria-pressed={direction === key}
                  className="min-h-10 rounded-full bg-slate-100 px-4 text-sm font-semibold text-slate-700 aria-pressed:bg-emerald-700 aria-pressed:text-white"
                  onClick={() => { setDirection(key); setPage(1); }}>
                  {title}
                </button>
              ))}
            </div>
            {loadingHistory ? <p role="status" className="py-6 text-sm text-slate-600">Загружаем операции…</p>
              : historyFailed ? <Button onClick={() => setRetry(value => value + 1)}>Повторить загрузку</Button>
              : loyalty.transactions.length > 0 ? (
              <div className="divide-y divide-slate-100">
                {loyalty.transactions.map((t) => (
                  <div key={t.id} className="flex items-center justify-between py-4">
                    <div className="flex items-center gap-3.5">
                      <span
                        className={`flex size-9 items-center justify-center rounded-xl font-black text-sm ${
                          t.amount > 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-600"
                        }`}
                      >
                        {t.amount > 0 ? "+" : "-"}
                      </span>
                      <div>
                        <h3 className="text-xs font-bold text-slate-800">{t.description}</h3>
                        <span className="text-[10px] text-slate-400">
                          {new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(t.created_date))}
                        </span>
                      </div>
                    </div>
                    <span className={`ml-2 shrink-0 text-right text-sm font-black ${t.amount > 0 ? "text-emerald-700" : "text-slate-800"}`}>
                      {t.amount > 0 ? `+${t.amount}` : t.amount}
                      <span className="block text-xs font-medium">{pointLabel(t.amount)}</span>
                    </span>
                  </div>
                ))}
                <Pagination className="pt-4" page={loyalty.page} pages={loyalty.pages} onPageChange={setPage}
                  limit={loyalty.limit} onLimitChange={changeLimit}
                  scrollTarget="transactions" disabled={isPending || loadingHistory} />
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-400">
                {direction === "all" ? "Операций пока нет." : direction === "credit" ? "Пополнений пока нет." : "Списаний пока нет."}
              </div>
            )}
          </div>
        </Container>
      </main>
      <Footer />
    </>
  );
};
