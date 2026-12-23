"use client";

import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { Pagination, useListPagination, useListRequest } from "@/shared/ui/pagination";
import { useCallback, useState, useTransition } from "react";
import { Check, Star, X } from "lucide-react";
import { getAdminErrorMessage, adminApiClient, API_ENDPOINTS, getStoredAdminAccessToken } from "@/shared/api";
import { Button } from "@/shared/ui";

interface ReviewItem {
  id: number;
  product_id: number;
  user_name: string;
  rating: number;
  text: string;
  pros?: string | null;
  cons?: string | null;
  is_approved: boolean;
  created_date: string;
}

export interface ListResult { items: ReviewItem[]; pages: number }

export default function AdminReviewsView({ initialData }: { initialData: ListResult | null }) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reviews, setReviews] = useState<ReviewItem[] | null>(initialData?.items ?? null);
  const { page, setPage, limit, changeLimit, searchParams } = useListPagination();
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

      const data = await adminApiClient.get<ListResult>(url, { page, limit }, {
        Authorization: `Bearer ${token}`,
      }, signal);
      if (!signal?.aborted) {
        setPages(data.pages);
        if (page > Math.max(1, data.pages)) setPage(Math.max(1, data.pages));
        else setReviews(data.items);
      }
    } catch (error: unknown) {
      if (signal?.aborted) return;
      setReviews([]);
      setErrorMessage(getAdminErrorMessage(error, "Не удалось загрузить отзывы."));
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, [filterApproved, page, limit, setPage]);

  const [liveRevision, setLiveRevision] = useState(0);
  useListRequest(loadReviews, !!initialData, 0, liveRevision);
  useLiveReload("staff-moderation reviews", () => setLiveRevision(value => value + 1));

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
        await loadReviews();
      } catch (error: unknown) {
        setErrorMessage(getAdminErrorMessage(error, "Не удалось изменить публикацию отзыва."));
      }
    });
  };

  return (
    <div className="space-y-6">
      {errorMessage ? <div role="alert" className="space-y-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700"><p>{errorMessage}</p><Button disabled={isLoading || isPending} variant="secondary" onClick={() => void loadReviews()}>Повторить загрузку</Button></div> : null}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Модерация отзывов</h1>
          <p className="text-xs text-slate-500">Проверка и управление отзывами покупателей на товары</p>
        </div>

        <div className="flex items-center gap-2">
          {["all", "approved", "pending"].map((f) => (
            <Button
              key={f}
              disabled={isPending}
              aria-pressed={filterApproved === f}
              onClick={() => setPage(1, { status: f === "all" ? "" : f })}
              variant={filterApproved === f ? "primary" : "secondary"}
              className="h-9 px-3.5 text-xs"
            >
              {f === "all" ? "Все" : f === "approved" ? "Одобренные" : "На модерации"}
            </Button>
          ))}
        </div>
      </div>

      <div aria-busy={isLoading} className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        {isLoading && !reviews ? <p role="status" className="sr-only">Загрузка отзывов...</p> : reviews?.length ? (
          <div className="divide-y divide-slate-100">
            {reviews.map((r) => (
              <div key={r.id} className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-100 font-bold text-xs text-slate-700">
                      {r.user_name.charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <span className="block text-xs font-bold text-slate-900 [overflow-wrap:anywhere]">{r.user_name}</span>
                      <span className="block text-[10px] text-slate-400">
                        Товар ID: {r.product_id} • {new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Moscow" }).format(new Date(r.created_date))}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <div className="flex text-amber-400">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star key={s} size={14} className={s <= r.rating ? "fill-amber-400 text-amber-400" : "text-slate-200"} />
                      ))}
                    </div>
                    <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                      r.is_approved ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                    }`}>
                      {r.is_approved ? "Опубликован" : "Скрыт"}
                    </span>
                  </div>
                </div>

                <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700 [overflow-wrap:anywhere]">{r.text}</p>

                {r.pros ? <p className="text-xs text-slate-600 [overflow-wrap:anywhere]"><strong className="text-emerald-700">Плюсы:</strong> {r.pros}</p> : null}
                {r.cons ? <p className="text-xs text-slate-600 [overflow-wrap:anywhere]"><strong className="text-rose-600">Минусы:</strong> {r.cons}</p> : null}

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-50">
                  {!r.is_approved ? (
                    <Button
                      onClick={() => handleModerate(r.id, true)}
                      disabled={isPending || isLoading}
                      className="h-8 px-3 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700"
                    >
                      <Check size={14} /> Одобрить
                    </Button>
                  ) : (
                    <Button
                      onClick={() => handleModerate(r.id, false)}
                      disabled={isPending || isLoading}
                      variant="secondary"
                      className="h-8 px-3 text-xs gap-1.5 text-rose-600 hover:bg-rose-50"
                    >
                      <X size={14} /> Скрыть
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-12 text-center text-xs text-slate-400">
            {errorMessage ? "Данные отзывов недоступны" : "Отзывы не найдены"}
          </div>
        )}
      </div>
      <Pagination page={page} pages={pages} limit={limit} onLimitChange={changeLimit} onPageChange={setPage} disabled={isLoading || isPending} />
    </div>
  );
}
