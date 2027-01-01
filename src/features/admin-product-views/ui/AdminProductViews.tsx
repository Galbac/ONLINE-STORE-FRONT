"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BarChart3, Eye, Users, X } from "lucide-react";
import {
  adminProductApi,
  productViewPeriods,
  type ProductViewPeriod,
  type ProductViewStats,
} from "@/entities/admin-product";
import { getAdminErrorMessage } from "@/shared/api";
import { cn } from "@/shared/config";
import { useModalFocus } from "@/shared/lib/useModalFocus";

type Product = { id: number; name: string };
type Query = { period: ProductViewPeriod; date_from?: string; date_to?: string };

type Report = { query: Query } & (
  | { stats: ProductViewStats; error?: never }
  | { stats?: never; error: string }
);

export function AdminProductViews({
  product,
  totalViews,
  initialQuery = { period: "all" },
}: {
  product: Product;
  totalViews?: number;
  initialQuery?: Query;
}) {
  const [query, setQuery] = useState<Query | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const pending = !!query && !report;

  const close = () => {
    setQuery(null);
    setReport(null);
  };

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const { signal } = controller;
    adminProductApi
      .getViews(product.id, query, signal)
      .then((stats) => {
        if (!signal.aborted) setReport({ query, stats });
      })
      .catch((reason) => {
        if (!signal.aborted)
          setReport({
            query,
            error: getAdminErrorMessage(reason, "Не удалось получить статистику"),
          });
      });
    return () => controller.abort();
  }, [product.id, query]);

  return (
    <>
      <button
        type="button"
        title="Просмотры товара"
        aria-label={`Просмотры товара «${product.name}»${totalViews !== undefined ? ", всего " + totalViews : ""}`}
        aria-haspopup="dialog"
        className={cn(
          "border-border hover:bg-bg-hover inline-flex h-11 items-center justify-center gap-2 rounded-lg border text-sm font-bold transition",
          totalViews !== undefined
            ? "relative z-10 min-w-14 px-2 text-emerald-800 tabular-nums @5xl:h-9"
            : "px-4",
        )}
        aria-busy={pending}
        onClick={(event) => {
          if (query) return;
          event.currentTarget.focus({ preventScroll: true });
          setQuery(initialQuery);
        }}
        onBlur={() => {
          if (pending) close();
        }}
        onKeyDown={(event) => {
          if (pending && event.key === "Escape") close();
        }}
      >
        <BarChart3 size={17} />
        {totalViews !== undefined ? totalViews.toLocaleString("ru-RU") : "Просмотры"}
      </button>
      {query &&
        report &&
        createPortal(
          <ViewsDialog
            product={product}
            close={close}
            query={query}
            setQuery={setQuery}
            report={report}
          />,
          document.body,
        )}
    </>
  );
}

function ViewsDialog({
  product,
  close,
  query,
  setQuery,
  report,
}: {
  product: Product;
  close: () => void;
  query: Query;
  setQuery: (query: Query) => void;
  report: Report;
}) {
  const dialog = useModalFocus<HTMLDivElement>(true, close);
  const { stats, error } = report;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());
  const [from, setFrom] = useState(query.date_from ?? today);
  const [to, setTo] = useState(query.date_to ?? "");

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-3"
      onClick={close}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-views-title"
        className="bg-bg-primary max-h-[90dvh] w-full max-w-xl space-y-5 overflow-y-auto rounded-2xl p-4 shadow-xl sm:p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="product-views-title" className="text-xl font-bold">
              Просмотры товара
            </h2>
            <p className="text-text-secondary mt-1 text-sm break-words">{product.name}</p>
          </div>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={close}
            className="hover:bg-bg-hover rounded-lg p-2"
          >
            <X size={20} />
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {productViewPeriods.map(([period, label]) => (
            <button
              type="button"
              key={period}
              aria-pressed={query.period === period}
              className={cn(
                "rounded-lg border px-3 py-2 text-sm font-semibold transition",
                query.period === period
                  ? "border-accent-primary bg-accent-primary text-accent-contrast"
                  : "border-border hover:bg-bg-hover",
              )}
              onClick={() => {
                if (period === "custom") {
                  setFrom(today);
                  setTo("");
                  setQuery({ period, date_from: today });
                } else {
                  setQuery({ period });
                }
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {query.period === "custom" && (
          <form
            className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setQuery({ period: "custom", date_from: from, date_to: to || from });
            }}
          >
            <label className="min-w-0 text-sm font-semibold">
              Начало
              <input
                type="date"
                required
                value={from}
                max={today}
                onChange={(event) => setFrom(event.target.value)}
                className="border-border mt-1 h-10 w-full min-w-0 rounded-lg border px-2 font-normal"
              />
            </label>
            <label className="min-w-0 text-sm font-semibold">
              Конец
              <input
                type="date"
                value={to}
                min={from}
                max={today}
                onChange={(event) => setTo(event.target.value)}
                className="border-border mt-1 h-10 w-full min-w-0 rounded-lg border px-2 font-normal"
              />
            </label>
            <ReadySubmit type="submit" className="bg-accent-primary text-accent-contrast col-span-2 h-10 rounded-lg px-4 text-sm font-bold sm:col-span-1">
              Показать
            </ReadySubmit>
            <p className="text-text-muted col-span-full text-xs">
              Для одного дня заполните только первую дату.
            </p>
          </form>
        )}
        {!stats ? (
          <div role="alert" className="text-error text-sm">
            {error}{" "}
            <button
              type="button"
              className="font-bold underline"
              onClick={() => setQuery({ ...query })}
            >
              Повторить
            </button>
          </div>
        ) : (
          <div aria-live="polite" aria-busy={report.query !== query}>
            <p className="text-text-secondary mb-2 min-h-5 text-xs">
              {`${formatRange(stats)} · Московское время`}
            </p>
            <dl className="grid grid-cols-2 gap-3">
              <div className="bg-bg-secondary rounded-xl p-3 sm:p-4">
                <dt className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  <Eye size={17} />
                  Всего просмотров
                </dt>
                <dd className="mt-2 text-2xl font-bold tabular-nums">
                  {stats.total_views.toLocaleString("ru-RU")}
                </dd>
              </div>
              <div className="rounded-xl bg-emerald-50 p-3 text-emerald-900 sm:p-4">
                <dt className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  <Users size={17} />
                  Уникальные посетители
                </dt>
                <dd className="mt-2 text-2xl font-bold tabular-nums">
                  {stats.unique_visitors.toLocaleString("ru-RU")}
                </dd>
              </div>
            </dl>
          </div>
        )}
        <p className="text-text-secondary text-xs leading-relaxed">
          Учитываются открытия страницы товара и быстрые просмотры во всех магазинах. За выбранный
          период каждый аккаунт учитывается один раз, гости — по браузеру.
        </p>
      </div>
    </div>
  );
}

function formatRange({ date_from, date_to }: ProductViewStats) {
  const format = (date: string) => date.split("-").reverse().join(".");
  if (!date_from) return "За всё время";
  return date_from === date_to ? format(date_from) : `${format(date_from)} — ${format(date_to)}`;
}
