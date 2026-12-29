"use client";

import { useLiveFallback, useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { productApi, type ProductListParams, type ProductListResponse, type ProductSearchParams } from "@/entities/product";
import { CatalogCartButton, CatalogFavoriteButton } from "@/features/catalog-product-actions";
import { cn } from "@/shared/config";
import { ProductCard, type ProductViewMode } from "@/shared/ui";

let lastVisit: {
  visit: number;
  key: string;
  top: number;
  extraPages: ProductListResponse[];
} | null = null;

type CatalogProductFeedProps = (
  | { search: true; params: ProductSearchParams }
  | { search?: false; params: ProductListParams }
) & {
  initialProducts: ProductListResponse;
  viewMode: ProductViewMode;
  cartProductIds: number[];
  favoriteProductIds: number[];
};

export const CatalogProductFeed = ({
  initialProducts,
  params,
  search,
  viewMode,
  cartProductIds,
  favoriteProductIds,
}: CatalogProductFeedProps) => {
  const key = JSON.stringify([params, viewMode]);
  const first = useLiveFallback("catalog coupons", initialProducts, async signal => {
    const page = search ? await productApi.search(params, signal) : await productApi.getList(params, signal);
    if (page.page !== initialProducts.page) throw new Error("Неверная страница каталога");
    return page;
  });
  const [extraPages, setExtraPages] = useState<ProductListResponse[]>([]);
  const last = extraPages.at(-1) ?? first;
  const hasMore = !search && last.items.length > 0 && last.page < last.pages;
  const products = useMemo(() => {
    const byId = new Map(first.items.map(item => [item.id, item]));
    for (const batch of extraPages) {
      for (const item of batch.items) {
        if (!byId.has(item.id)) byId.set(item.id, item);
      }
    }
    return [...byId.values()];
  }, [first, extraPages]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const pending = useRef<AbortController | null>(null);

  useLayoutEffect(() => {
    if (search) return;
    const saved = lastVisit;
    lastVisit = null;
    if (!saved || key !== saved.key || history.state?.catalogVisit !== saved.visit) return;
    setExtraPages(saved.extraPages);
    requestAnimationFrame(() => window.scrollTo({ top: saved.top, behavior: "instant" }));
  }, [key, search]);

  const reload = useRef<AbortController | null>(null);
  useEffect(() => () => {
    pending.current?.abort();
    reload.current?.abort();
  }, []);
  useLiveReload("catalog coupons", () => {
    if (search || !extraPages.length) return;
    reload.current?.abort();
    const controller = new AbortController();
    reload.current = controller;
    const sync = async () => {
      for (const { page } of extraPages) {
        const updated = await productApi.getList({ ...params, page }, controller.signal);
        if (controller.signal.aborted) return;
        setExtraPages(current => current.map(batch => batch.page === page ? updated : batch));
      }
    };
    void sync().catch(() => { if (!controller.signal.aborted) setError(true); });
  });

  const loadMore = useCallback(async () => {
    if (search || pending.current || !hasMore) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setError(false);
    try {
      const page = last.page + 1;
      const response = await productApi.getList({ ...params, page }, controller.signal);
      if (controller.signal.aborted) return;
      if (response.page !== page) throw new Error("Неверная страница каталога");
      setExtraPages(current => [...current, response]);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [hasMore, last.page, params, search]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore || loading || error || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting && entry.target.isConnected)) void loadMore();
      },
      { rootMargin: "0px 0px 1200px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [error, hasMore, loading, loadMore]);

  const gridClassName = search ? cn(
    "mt-4 grid gap-4",
    viewMode === "grid" ? "grid-cols-2 md:grid-cols-3 xl:grid-cols-4" : "grid-cols-1",
  ) : cn(
    "mt-5 grid gap-3.5 sm:gap-4",
    viewMode === "grid" ? "grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" : "grid-cols-1",
  );
  const cartIds = new Set(cartProductIds);
  const favoriteIds = new Set(favoriteProductIds);

  return (
    <>
      <div className={gridClassName} aria-busy={loading} onClickCapture={event => {
        if (!search && !event.metaKey && !event.ctrlKey && event.target instanceof Element && event.target.closest('a[href^="/product/"]')) {
          const visit = Date.now();
          history.replaceState({ ...history.state, catalogVisit: visit }, "");
          lastVisit = { visit, key, top: window.scrollY, extraPages };
        }
      }}>
        {products.map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            variant={viewMode}
            initialInCart={cartIds.has(product.id)}
            cartControl={
              <CatalogCartButton
                {...(!search && { className: "h-10 w-full font-bold" })}
                initialInCart={cartIds.has(product.id)}
                productId={product.id}
                productName={(product.name ?? "").trim()}
                minQuantity={product.min_quantity}
                quantityStep={product.quantity_step}
                unit={product.unit}
              />
            }
            favoriteControl={
              <CatalogFavoriteButton
                initialFavorite={favoriteIds.has(product.id)}
                productId={product.id}
                productName={(product.name ?? "").trim()}
              />
            }
          />
        ))}
      </div>
      {hasMore ? (
        <div
          ref={sentinelRef}
          className="mt-6 flex min-h-16 flex-col items-center justify-center gap-3 [overflow-anchor:none]"
          role="status"
          aria-live="polite"
        >
          {error ? (
            <>
              <p className="text-sm text-slate-500">Не удалось загрузить следующие товары.</p>
              <button
                type="button"
                onClick={() => void loadMore()}
                className="rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-emerald-700"
              >
                Повторить загрузку
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={loading}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50 disabled:cursor-wait disabled:opacity-70"
            >
              {loading ? (
                <>
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                  Загружаем товары…
                </>
              ) : "Показать ещё"}
            </button>
          )}
        </div>
      ) : null}
    </>
  );
};
