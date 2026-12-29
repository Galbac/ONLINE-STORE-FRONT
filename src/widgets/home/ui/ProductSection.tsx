"use client";

import { discountApi } from "@/entities/discount";
import { productApi, type ProductShortResponse } from "@/entities/product";
import { CatalogCartButton, CatalogFavoriteButton } from "@/features/catalog-product-actions";
import { useLiveFallback } from "@/shared/lib/hooks/useLiveReload";
import { Container, ProductCard, Section } from "@/shared/ui";

interface ProductSectionProps {
  source: "popular" | "discounted" | "new";
  storeId: number | undefined;
  title: string;
  href: string;
  products: ProductShortResponse[];
  cartProductIds: Set<number>;
  favoriteProductIds: Set<number>;
  badge?: string;
}

export const ProductSection = ({
  badge,
  cartProductIds,
  favoriteProductIds,
  href,
  products: initial,
  source,
  storeId,
  title,
}: ProductSectionProps) => {
  const products = useLiveFallback("catalog coupons", initial, async signal => {
    if (source === "discounted") {
      return (await discountApi.getProducts(storeId === undefined ? {} : { store_id: storeId }, signal)).items;
    }
    if (source === "new") return (await productApi.getNew(storeId, signal)).items;
    return (await productApi.getPopular(storeId, signal)).items;
  });
  if (!products.length) return null;

  return (
    <Container>
      <Section href={href} title={title}>
        {badge ? (
          <span className="-mt-3 mb-4 inline-block text-xs font-semibold text-emerald-700">
            {badge}
          </span>
        ) : null}
        <div className="grid grid-cols-2 gap-3.5 sm:gap-4 lg:grid-cols-4">
          {products.slice(0, 8).map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              initialInCart={cartProductIds.has(product.id)}
              cartControl={
                <CatalogCartButton
                  className="h-10 w-full font-bold"
                  initialInCart={cartProductIds.has(product.id)}
                  productId={product.id}
                  productName={(product.name ?? "").trim()}
                  minQuantity={product.min_quantity}
                  quantityStep={product.quantity_step}
                  unit={product.unit}
                />
              }
              favoriteControl={
                <CatalogFavoriteButton
                  initialFavorite={favoriteProductIds.has(product.id)}
                  productId={product.id}
                  productName={(product.name ?? "").trim()}
                />
              }
            />
          ))}
        </div>
      </Section>
    </Container>
  );
};
