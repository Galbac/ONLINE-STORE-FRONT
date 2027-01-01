"use client";

import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { Pagination, useListPagination } from "@/shared/ui/pagination";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useEffect, useState, useTransition } from "react";
import { Plus, Star, ThumbsDown, ThumbsUp } from "lucide-react";
import { apiClient, API_ENDPOINTS, extractErrorMessage } from "@/shared/api";
import { formatReviewCount } from "@/shared/lib/format";
import { Button, getStoredAccessToken } from "@/shared/ui";

interface ReviewItem {
  id: number;
  product_id: number;
  user_name: string;
  rating: number;
  text: string;
  pros?: string | null;
  cons?: string | null;
  created_date: string;
}

interface ReviewListResponse {
  items: ReviewItem[];
  total: number;
  average_rating: number;
  pages: number;
}

interface ProductReviewsProps {
  productId: number;
}

export const ProductReviews = ({ productId }: ProductReviewsProps) => {
  const pathname = usePathname();
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const { page, setPage, limit, changeLimit } = useListPagination();
  const [pages, setPages] = useState(0);
  const [total, setTotal] = useState(0);
  const [average, setAverage] = useState(5.0);
  const [canReview, setCanReview] = useState(false);
  const [eligibilityLoaded, setEligibilityLoaded] = useState(false);
  const [eligibilityError, setEligibilityError] = useState("");
  const [eligibilityRetry, setEligibilityRetry] = useState(0);
  const [isLoadingReviews, setIsLoadingReviews] = useState(true);
  const [reviewsLoadError, setReviewsLoadError] = useState("");
  const [reviewsRetry, setReviewsRetry] = useState(0);
  const [showForm, setShowForm] = useState(false);

  // Form states
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [text, setText] = useState("");
  const [pros, setPros] = useState("");
  const [cons, setCons] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [isPending, startTransition] = useTransition();

  // Restore draft review if saved within 10 minutes (600,000 ms)
  useLiveReload("reviews", () => setReviewsRetry(n => n + 1));
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem(`pending_review_${productId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        const TEN_MINUTES_MS = 10 * 60 * 1000;
        if (Date.now() - parsed.savedAt < TEN_MINUTES_MS) {
          if (parsed.rating) setRating(parsed.rating);
          if (parsed.text) setText(parsed.text);
          if (parsed.pros) setPros(parsed.pros);
          if (parsed.cons) setCons(parsed.cons);
          const token = getStoredAccessToken();
          if (token) {
            setSuccessMsg("Ваш черновик отзыва восстановлен.");
          }
        } else {
          localStorage.removeItem(`pending_review_${productId}`);
        }
      }
    } catch (_) {}
  }, [productId]);

  useEffect(() => {
    let isMounted = true;
    const token = getStoredAccessToken();
    setIsAuthenticated(Boolean(token));
    setEligibilityError("");
    setCanReview(false);
    if (!token) {
      setCanReview(false);
      setEligibilityLoaded(true);
      return () => {
        isMounted = false;
      };
    }

    setEligibilityLoaded(false);
    apiClient
      .get<{ can_review: boolean }>(API_ENDPOINTS.REVIEW.ELIGIBILITY(productId))
      .then((result) => {
        if (isMounted) setCanReview(result.can_review);
      })
      .catch((error: unknown) => {
        if (isMounted) {
          setCanReview(false);
          setEligibilityError(extractErrorMessage(error, "Не удалось проверить покупку товара."));
        }
      })
      .finally(() => {
        if (isMounted) setEligibilityLoaded(true);
      });

    return () => {
      isMounted = false;
    };
  }, [productId, eligibilityRetry]);

  useEffect(() => {
    let active = true;
    setIsLoadingReviews(true);
    setReviewsLoadError("");
    setReviews([]);
    setTotal(0);
    const fetchReviews = async () => {
      try {
        const data = await apiClient.get<ReviewListResponse>(
          API_ENDPOINTS.REVIEW.BY_PRODUCT(productId), { page, limit },
        );
        if (active) {
          setPages(data.pages);
          if (page > Math.max(1, data.pages)) setPage(Math.max(1, data.pages));
          setReviews(data.items);
          setTotal(data.total);
          setAverage(data.average_rating);
        }
      } catch (error: unknown) {
        if (active) setReviewsLoadError(extractErrorMessage(error, "Не удалось загрузить отзывы."));
      } finally {
        if (active) setIsLoadingReviews(false);
      }
    };
    void fetchReviews();
    return () => { active = false; };
  }, [productId, reviewsRetry, page, limit, setPage]);

  const openForm = () => {
    setErrorMsg("");
    setSuccessMsg("");
    setShowForm(true);
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const token = getStoredAccessToken();
    if (!token) {
      setErrorMsg("Войдите в аккаунт и приобретите этот товар, чтобы оставить отзыв.");
      return;
    }
    if (!canReview) {
      setErrorMsg("Оставить отзыв можно после получения заказа с этим товаром.");
      return;
    }
    if (text.trim().length < 3) {
      setErrorMsg("Текст отзыва должен быть не менее 3 символов.");
      e.currentTarget.querySelector("textarea")?.focus();
      return;
    }

    startTransition(async () => {
      try {
        setErrorMsg("");
        const data = { rating, text: text.trim(), pros: pros.trim() || null, cons: cons.trim() || null };
        const review = await apiClient.post<typeof data, { is_approved: boolean }>(
          API_ENDPOINTS.REVIEW.BY_PRODUCT(productId),
          data,
          { Authorization: `Bearer ${token}` },
        );
        if (typeof window !== "undefined") {
          localStorage.removeItem(`pending_review_${productId}`);
        }
        setSuccessMsg(review.is_approved === false
          ? "Отзыв сохранён и скрыт от других покупателей."
          : "Спасибо! Ваш отзыв опубликован.");
        setText("");
        setPros("");
        setCons("");
        setShowForm(false);
        setPage(1);
        setReviewsRetry((value) => value + 1);
      } catch (error: unknown) {
        setErrorMsg(extractErrorMessage(error, "Не удалось отправить отзыв. Попробуйте позже."));
      }
    });
  };

  const eligibilityFeedback = eligibilityError ? (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-rose-700">
      <span>{eligibilityError}</span>
      <Button variant="secondary" onClick={() => setEligibilityRetry((current) => current + 1)}>
        Повторить проверку покупки
      </Button>
    </div>
  ) : (
    <span className="text-xs font-medium text-slate-500">
      {eligibilityLoaded ? "Отзыв доступен после покупки товара" : "Проверяем возможность оставить отзыв…"}
    </span>
  );

  if (isLoadingReviews && !showForm) {
    return <section role="status" aria-busy="true" className="sr-only">Загрузка отзывов…</section>;
  }

  const loadFailure = reviewsLoadError ? (
    <div role="alert" className="space-y-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">
      <p>{reviewsLoadError}</p>
      <Button variant="secondary" onClick={() => setReviewsRetry((current) => current + 1)}>
        Повторить загрузку отзывов
      </Button>
    </div>
  ) : null;

  if (reviewsLoadError && !showForm) {
    return (
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Отзывы покупателей</h2>
        {successMsg ? <p role="status" className="text-sm text-emerald-800">{successMsg}</p> : null}
        {loadFailure}
        {isAuthenticated && (!eligibilityLoaded || eligibilityError || !canReview) ? eligibilityFeedback : null}
      </section>
    );
  }

  if (total === 0 && !showForm) {
    return (
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4.5 sm:p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-xl bg-amber-50 text-amber-500 shrink-0">
              <Star size={18} className="fill-amber-400 text-amber-400" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-800">★ Отзывы покупателей · Пока нет оценок</p>
              <p className="text-xs text-slate-400">Отзывы могут оставлять покупатели этого товара.</p>
            </div>
          </div>
          {isAuthenticated ? (
            eligibilityLoaded && canReview ? (
              <button
                type="button"
                onClick={openForm}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 transition active:scale-95 cursor-pointer"
              >
                <Plus size={15} /> Написать первый отзыв
              </button>
            ) : (
              eligibilityFeedback
            )
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(pathname)}`}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 transition"
            >
              Войти, чтобы оставить отзыв
            </Link>
          )}
        </div>
        {successMsg ? <p role="status" className="mt-3 text-sm text-emerald-800">{successMsg}</p> : null}
      </section>
    );
  }

  return (
    <section id="product-reviews" className="scroll-mt-48 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-6">
        <div>
          <h2 className="text-2xl font-black text-slate-900">Отзывы покупателей</h2>
          <div className="mt-2 flex items-center gap-3">
          {total > 0 ? (
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 text-amber-500">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    size={18}
                    className={star <= Math.round(average) ? "fill-amber-400 text-amber-400" : "text-slate-200"}
                  />
                ))}
              </div>
              <span className="text-lg font-black text-slate-900">{average.toFixed(1)}</span>
              <span className="text-xs text-slate-400">• {formatReviewCount(total)}</span>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">
                Нет оценок
              </span>
              <span className="text-xs text-slate-400">Будьте первым, кто оставит отзыв!</span>
            </div>
          )}
          </div>
        </div>

        {showForm ? (
          <Button className="gap-2" onClick={() => setShowForm(false)} variant="secondary">
            Скрыть форму
          </Button>
        ) : canReview ? (
          <Button className="gap-2" onClick={openForm}>
            <Plus size={16} /> Оставить отзыв
          </Button>
        ) : isAuthenticated ? (
          eligibilityFeedback
        ) : (
          <Link href={`/login?next=${encodeURIComponent(pathname)}`} className="text-sm font-bold text-emerald-700">
            Войдите, чтобы оставить отзыв
          </Link>
        )}
      </div>

      {successMsg ? (
        <div role="status" className="mt-4 rounded-xl bg-emerald-50 p-4 text-xs font-bold text-emerald-800">
          {successMsg}
        </div>
      ) : null}

      {/* Review Form */}
      {showForm && (
        <form onSubmit={handleSubmit} className="mt-6 rounded-2xl bg-slate-50 p-6 border border-slate-200/70 space-y-4 animate-in fade-in-0 duration-200">
          <h3 className="text-sm font-bold text-slate-900">Ваша оценка товару</h3>
          <div role="group" aria-label="Оценка товара" className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                aria-label={`Оценка ${star} из 5`}
                aria-pressed={rating === star}
                className="p-1 text-amber-400 hover:scale-110 transition-transform"
                onMouseEnter={() => setHoverRating(star)}
                onMouseLeave={() => setHoverRating(0)}
                onClick={() => setRating(star)}
              >
                <Star
                  size={26}
                  className={star <= (hoverRating || rating) ? "fill-amber-400 text-amber-400" : "text-slate-300"}
                />
              </button>
            ))}
          </div>

          <div>
            <label htmlFor={`review-comment-${productId}`} className="block text-xs font-semibold text-slate-700 mb-1">
              Комментарий <span className="text-rose-500">*</span>
            </label>
            <textarea
              id={`review-comment-${productId}`}
              className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
              rows={3}
              placeholder="Расскажите о вкусе, качестве и свежести..."
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setErrorMsg("");
              }}
              required
              maxLength={2000}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`review-pros-${productId}`} className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                <ThumbsUp size={13} className="text-emerald-600" /> Достоинства
              </label>
              <input
                id={`review-pros-${productId}`}
                maxLength={500}
                className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs outline-none focus:border-emerald-500"
                placeholder="Что понравилось?"
                value={pros}
                onChange={(e) => setPros(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor={`review-cons-${productId}`} className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                <ThumbsDown size={13} className="text-rose-500" /> Недостатки
              </label>
              <input
                id={`review-cons-${productId}`}
                maxLength={500}
                className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs outline-none focus:border-emerald-500"
                placeholder="Что можно улучшить?"
                value={cons}
                onChange={(e) => setCons(e.target.value)}
              />
            </div>
          </div>

          {errorMsg ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-50 border border-rose-200/80 p-3 text-xs font-semibold text-rose-700 animate-in fade-in-0 duration-150">
              <span>{errorMsg}</span>
              {!isAuthenticated ? (
                <Link
                  href="/login"
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 transition"
                >
                  Войти в аккаунт →
                </Link>
              ) : null}
            </div>
          ) : null}

          <div className="flex justify-end">
            <Button type="submit" disabled={isPending || !canReview || text.trim().length < 3}>
              {isPending ? "Отправка..." : "Опубликовать отзыв"}
            </Button>
          </div>
        </form>
      )}

      {/* Reviews List */}
      <div className="mt-8 space-y-4" aria-busy={isLoadingReviews}>
        {loadFailure ?? (reviews.length > 0 ? (
          reviews.map((r) => (
            <div key={r.id} className="rounded-2xl border border-slate-100 bg-slate-50/50 p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-800 font-bold text-xs">
                    {r.user_name.charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <span className="block text-xs font-bold text-slate-900 [overflow-wrap:anywhere]">{r.user_name}</span>
                    <span className="block text-[10px] text-slate-400">
                      {new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(new Date(r.created_date))}
                    </span>
                  </div>
                </div>
                <div className="flex shrink-0 text-amber-400">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star key={s} size={14} className={s <= r.rating ? "fill-amber-400 text-amber-400" : "text-slate-200"} />
                  ))}
                </div>
              </div>

              <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700 [overflow-wrap:anywhere]">{r.text}</p>

              {r.pros ? (
                <p className="text-xs text-slate-600 [overflow-wrap:anywhere]">
                  <strong className="text-emerald-700">Плюсы:</strong> {r.pros}
                </p>
              ) : null}
              {r.cons ? (
                <p className="text-xs text-slate-600 [overflow-wrap:anywhere]">
                  <strong className="text-rose-600">Минусы:</strong> {r.cons}
                </p>
              ) : null}
            </div>
          ))
        ) : (
          <div className="py-3.5 px-4 sm:px-5 rounded-2xl bg-slate-50/80 border border-slate-200/60 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex size-8 items-center justify-center rounded-xl bg-amber-50 text-amber-600 shrink-0">
                <Star size={16} className="fill-amber-400 text-amber-400" />
              </span>
              <div>
                <p className="text-xs font-bold text-slate-800">У этого товара пока нет отзывов</p>
                <p className="text-[11px] text-slate-400">Поделитесь своими впечатлениями о вкусе и качестве</p>
              </div>
            </div>
            {!showForm && canReview ? (
              <button
                type="button"
                onClick={openForm}
                className="text-xs font-bold text-emerald-700 bg-emerald-100/70 hover:bg-emerald-100 px-3.5 py-1.5 rounded-xl transition cursor-pointer"
              >
                Написать первый отзыв
              </button>
            ) : null}
          </div>
        ))}
      </div>
      <Pagination className="mt-5" label="Страницы отзывов" page={page} pages={pages}
        limit={limit} onLimitChange={changeLimit} onPageChange={setPage} scrollTarget="product-reviews" disabled={isPending} />
    </section>
  );
};
