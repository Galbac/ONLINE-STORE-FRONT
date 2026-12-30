"use client";

import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { Pagination, useListPagination, useListRequest } from "@/shared/ui/pagination";
import { useCallback, useState, useTransition } from "react";
import { Check, Package, Search, Star, X } from "lucide-react";
import { getAdminErrorMessage, adminApiClient, API_ENDPOINTS, getStoredAdminAccessToken } from "@/shared/api";
import { Button } from "@/shared/ui";
import { Thumbnail } from "@/shared/ui/thumbnail/Thumbnail";

interface ReviewItem {
  id: number;
  product_id: number;
  product_name?: string;
  product_article?: string | null;
  product_image_url?: string | null;
  user_name: string;
  rating: number;
  text: string;
  pros?: string | null;
  cons?: string | null;
  is_approved: boolean;
  created_date: string;
}

export interface ListResult { items: ReviewItem[]; total: number; pages: number }

export default function AdminReviewsView({ initialData }: { initialData: ListResult | null }) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reviews, setReviews] = useState<ReviewItem[] | null>(initialData?.items ?? null);
  const { page, setPage, limit, changeLimit, searchParams } = useListPagination();
  const [query, setQuery] = useState(searchParams.get("q")?.slice(0, 255) ?? "");
  const [total, setTotal] = useState(initialData?.total);
  const status = searchParams.get("status");
  const filterApproved = status === "approved" || status === "pending" ? status : "all";
  const [pages, setPages] = useState(initialData?.pages ?? 0);
  const [isLoading, setIsLoading] = useState(!initialData);
  const [isPending, startTransition] = useTransition();

  const loadReviews = useCallback(async (signal?: AbortSignal) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      let url = "/api/admin/reviews";
      if (filterApproved === "approved") url += "?is_approved=true";
      if (filterApproved === "pending") url += "?is_approved=false";

      const data = await adminApiClient.get<ListResult>(url, { page, limit, q: query.trim() || undefined }, {
        Authorization: `Bearer ${token}`,
      }, signal);
      if (!signal?.aborted) {
        setPages(data.pages);
        setTotal(data.total);
        if (page > Math.max(1, data.pages)) setPage(Math.max(1, data.pages));
        else setReviews(data.items);
      }
    } catch (error: unknown) {
      if (signal?.aborted) return;
      setReviews([]);
      setTotal(undefined);
      setPages(0);
      setErrorMessage(getAdminErrorMessage(error, "Не удалось загрузить отзывы."));
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, [filterApproved, page, limit, setPage, query]);

  const [liveRevision, setLiveRevision] = useState(0);
  useListRequest(loadReviews, !!initialData, query ? 250 : 0, liveRevision);
  useLiveReload("staff-moderation reviews", () => setLiveRevision(value => value + 1));

  function changeQuery(value: string) {
    setQuery(value);
    setPage(1, { q: value });
  }

  const handleModerate = (reviewId: number, isApproved: boolean) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;

    setErrorMessage(null);
    startTransition(async () => {
      try {
        await adminApiClient.patch(
          API_ENDPOINTS.REVIEW.MODERATE(reviewId),
          { is_approved: isApproved },
          { Authorization: `Bearer ${token}` },
        );
        setLiveRevision(value => value + 1);
      } catch (error: unknown) {
        setErrorMessage(getAdminErrorMessage(error, "Не удалось изменить публикацию отзыва."));
      }
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 max-lg:block">
        <div className="shift-list-head">
          <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Модерация отзывов</h1>

        </div>

        <div className="shift-review-filters flex items-center gap-2">
          {["all", "approved", "pending"].map((f) => (
            <Button
              key={f}
              disabled={isPending}
              aria-pressed={filterApproved === f}
              onClick={() => setPage(1, { status: f === "all" ? "" : f })}
              variant={filterApproved === f ? "primary" : "secondary"}
              className="h-9 px-3.5 text-xs"
            >
              {f === "all" ? "Все" : f === "approved" ? "Одобренные" : "Скрытые"}
            </Button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="relative min-w-0 flex-[1_1_20rem] lg:max-w-xl">
          <Search aria-hidden size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted" />
          <input type="search" value={query} onChange={event => changeQuery(event.target.value)}
            disabled={isPending} placeholder="Товар, артикул или отзыв" aria-label="Поиск отзывов" maxLength={255}
            className="min-h-11 w-full min-w-0 rounded-2xl border border-slate-200 bg-white py-2 pl-11 pr-3 text-base text-text-primary" />
        </label>
        {total != null && <span className="text-sm font-semibold text-text-secondary" aria-live="polite">Всего · {total}</span>}
      </div>
      {errorMessage ? <div role="alert" className="space-y-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700"><p>{errorMessage}</p><Button disabled={isLoading || isPending} variant="secondary" onClick={() => void loadReviews()}>Повторить загрузку</Button></div> : null}
      <div aria-busy={isLoading} className="min-w-0">
        {isLoading && !reviews ? <p role="status" className="sr-only">Загрузка отзывов...</p> : reviews?.length ? (
          <div className="space-y-3">
            {reviews.map((r) => (
              <div key={r.id} className="min-w-0 space-y-3 rounded-3xl border border-slate-200 bg-white p-4 sm:p-5">
                <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
                  <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-bg-secondary">
                    <Thumbnail src={r.product_image_url} size={56} fit="contain"><Package size={23} className="text-text-muted" aria-hidden /></Thumbnail>
                  </div>
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <h2 className="text-base font-bold text-text-primary">{r.product_name || `Товар №${r.product_id}`}</h2>
                    {r.product_article && <span className="text-xs font-medium text-text-secondary">Арт. {r.product_article}</span>}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-[1_1_15rem] items-center gap-3">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-rose-50 font-bold text-xs text-rose-800">
                      {r.user_name.charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <span className="block text-sm font-bold text-text-primary [overflow-wrap:anywhere]">{r.user_name}</span>
                      <span className="block text-xs text-text-secondary">
                        {new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Moscow" }).format(new Date(r.created_date))}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3 max-sm:w-full max-sm:justify-between">
                    <div className="flex text-amber-400" role="img" aria-label={`Оценка ${r.rating} из 5`}>
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star key={s} size={14} className={s <= r.rating ? "fill-amber-400 text-amber-400" : "text-slate-200"} />
                      ))}
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                      r.is_approved ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                    }`}>
                      {r.is_approved ? "Опубликован" : "Скрыт"}
                    </span>
                  </div>
                </div>

                <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700 [overflow-wrap:anywhere]">{r.text}</p>

                {r.pros ? <p className="text-xs text-slate-600 [overflow-wrap:anywhere]"><strong className="text-emerald-700">Плюсы:</strong> {r.pros}</p> : null}
                {r.cons ? <p className="text-xs text-slate-600 [overflow-wrap:anywhere]"><strong className="text-rose-600">Минусы:</strong> {r.cons}</p> : null}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <span className="text-xs font-semibold text-text-secondary">Отзыв №{r.id}</span>
                  {!r.is_approved ? (
                    <Button
                      onClick={() => handleModerate(r.id, true)}
                      disabled={isPending || isLoading}
                      className="min-h-11 px-4 text-sm gap-1.5 bg-emerald-600 hover:bg-emerald-700"
                    >
                      <Check size={14} /> Одобрить
                    </Button>
                  ) : (
                    <Button
                      onClick={() => handleModerate(r.id, false)}
                      disabled={isPending || isLoading}
                      variant="secondary"
                      className="min-h-11 px-4 text-sm gap-1.5 text-rose-600 hover:bg-rose-50"
                    >
                      <X size={14} /> Скрыть
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3 rounded-3xl bg-white py-12 text-center text-sm text-text-secondary">
            <p>{errorMessage ? "Данные отзывов недоступны" : "Отзывы не найдены"}</p>
            {!errorMessage && (query || filterApproved !== "all") && (
              <Button variant="secondary" onClick={() => { setQuery(""); setPage(1, { q: "", status: "" }); }}>Сбросить фильтры</Button>
            )}
          </div>
        )}
      </div>
      <Pagination page={page} pages={pages} limit={limit} onLimitChange={changeLimit} onPageChange={setPage} disabled={isLoading || isPending} />
    </div>
  );
}
