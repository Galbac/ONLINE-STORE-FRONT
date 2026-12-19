"use client";

import { useLayoutEffect } from "react";
import { type ProductListParams, type ProductListResponse } from "@/entities/product";
import { CatalogCartButton, CatalogFavoriteButton } from "@/features/catalog-product-actions";
import { cn } from "@/shared/config";
import { Pagination, ProductCard, type ProductViewMode } from "@/shared/ui";

let lastVisit: { visit: number; key: string; top: number } | null = null;

interface CatalogProductFeedProps {
  initialProducts: ProductListResponse;
  params: ProductListParams;
  viewMode: ProductViewMode;
  cartProductIds: number[];
  favoriteProductIds: number[];
}

export const CatalogProductFeed = ({
  initialProducts,
  params,
  viewMode,
  cartProductIds,
  favoriteProductIds,
}: CatalogProductFeedProps) => {
  const key = JSON.stringify([params, viewMode]);
  const { items: products, page, pages } = initialProducts;

  useLayoutEffect(() => {
    const saved = lastVisit;
    lastVisit = null;
    if (!saved || key !== saved.key || history.state?.catalogVisit !== saved.visit) return;
    requestAnimationFrame(() => window.scrollTo({ top: saved.top, behavior: "instant" }));
  }, [key, initialProducts]);

  const gridClassName = cn(
    "mt-5 grid gap-3.5 sm:gap-4",
    viewMode === "grid" ? "grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" : "grid-cols-1",
  );
  const cartIds = new Set(cartProductIds);
  const favoriteIds = new Set(favoriteProductIds);

  return (
    <>
      <div className={gridClassName} onClickCapture={event => {
        if (!event.metaKey && !event.ctrlKey && event.target instanceof Element && event.target.closest('a[href^="/product/"]')) {
          const visit = Date.now();
          history.replaceState({ ...history.state, catalogVisit: visit }, "");
          lastVisit = { visit, key, top: window.scrollY };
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
                className="h-10 w-full font-bold"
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
      <Pagination className="mt-6" label="Страницы каталога" page={page} pages={pages} />
    </>
  );
};
