"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { CartItemResponse } from "@/entities/cart";
import { productApi, type ProductDetailResponse } from "@/entities/product";
import { ProductPurchaseActions } from "@/features/product-purchase-actions";
import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { ProductArticleCopy } from "./ProductArticleCopy";
import { ProductGallery } from "./ProductGallery";
import { ProductStoresStock } from "./ProductStoresStock";

interface ProductOfferProps {
  initialProduct: ProductDetailResponse;
  selectedStoreId: number | undefined;
  initialFavorite: boolean;
  initialCartItem: CartItemResponse | undefined;
  description: ReactNode;
  children: ReactNode;
}

export const ProductOffer = ({
  initialProduct, selectedStoreId, initialFavorite, initialCartItem, description, children,
}: ProductOfferProps) => {
  const [revision, setRevision] = useState(0);
  const [liveProduct, setLiveProduct] = useState<ProductDetailResponse | null>(null);
  useLiveReload("catalog coupons", () => setRevision(value => value + 1));

  useEffect(() => {
    if (!revision) return;
    const controller = new AbortController();
    const { signal } = controller;
    void productApi.getBySlug(initialProduct.slug, {
      ...(selectedStoreId ? { store_id: selectedStoreId } : {}),
      with_similar: false,
      with_breadcrumbs: false,
    }, signal).then(next => {
      if (!signal.aborted && next.id === initialProduct.id) setLiveProduct(next);
    }).catch(() => {
      if (!signal.aborted) setLiveProduct(null);
    });
    return () => controller.abort();
  }, [revision, initialProduct.slug, initialProduct.id, selectedStoreId]);

  const product = liveProduct ?? initialProduct;
  const stockQuantity = Number(product.stock_quantity);
  const hasStock = product.is_available && Number.isFinite(stockQuantity) && stockQuantity > 0;
  const hasLowStock = hasStock && isLowStock(product.stock_quantity);

  return (
    <>
      <ProductGallery images={product.images} productName={product.name} />
      <div className="min-w-0">
        <p className="text-text-secondary mb-3 text-sm">
          {product.category?.name ?? "Каталог"}
        </p>
        <h1 className="text-text-primary text-2xl leading-tight font-bold break-words sm:text-4xl">
          {product.name}
        </h1>

        <div className="mt-4 flex items-center gap-2">
          <ProductArticleCopy
            article={product.article || product.id.toString().padStart(6, "0")}
          />
        </div>

        {!product.stores_stock?.some(store => store.store_id === selectedStoreId) && (
          <p className={hasLowStock || !hasStock ? "mt-6 text-sm font-semibold text-error" : "mt-6 text-sm font-semibold text-success"}>
            {hasStock ? "В наличии " + formatQuantity(product.stock_quantity) + " " + unitLabel(product.unit) : product.stock_display}
          </p>
        )}

        <ProductUnitInfo product={product} />
        <ProductStoresStock
          storesStock={product.stores_stock}
          initialStoreId={selectedStoreId}
          unit={unitLabel(product.unit)}
        />

        {children}

        <ProductPurchaseActions
          discountPercent={product.discount_percent}
          initialFavorite={initialFavorite}
          initialCartItem={initialCartItem}
          isAvailable={product.is_available}
          minQuantity={product.min_quantity}
          oldPrice={product.old_price}
          price={product.price}
          productId={product.id}
          productName={product.name}
          quantityStep={product.quantity_step}
          stockQuantity={product.stock_quantity}
          unit={product.unit}
        />
        {description}
      </div>
    </>
  );
};

interface ProductUnitInfoProps {
  product: ProductDetailResponse;
}

const ProductUnitInfo = ({ product }: ProductUnitInfoProps) => {
  return (
    <div className="my-5 grid grid-cols-3 gap-3 rounded-2xl border border-slate-100 bg-slate-50/50 p-3.5 shadow-2xs">
      <div className="min-w-0 text-center">
        <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Единица</p>
        <p className="mt-1 text-sm font-extrabold text-slate-800">{product.unit}</p>
      </div>
      <div className="min-w-0 border-x border-slate-200/80 px-2 text-center">
        <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
          Мин. заказ
        </p>
        <p className="mt-1 text-sm font-extrabold text-slate-800">
          {formatQuantity(product.min_quantity)} {unitLabel(product.unit)}
        </p>
      </div>
      <div className="min-w-0 text-center">
        <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
          Шаг заказа
        </p>
        <p className="mt-1 text-sm font-extrabold text-slate-800">
          {formatQuantity(product.quantity_step)} {unitLabel(product.unit)}
        </p>
      </div>
    </div>
  );
};

const isLowStock = (stockQuantity: string): boolean => {
  const stock = Number(stockQuantity);

  return Number.isFinite(stock) && stock > 0 && stock <= 6;
};

const formatQuantity = (value: string): string => {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return value;
  }

  return parsed.toLocaleString("ru-RU", { maximumFractionDigits: 3 });
};

const unitLabel = (unit?: string | null): string => {
  if (!unit) return "";
  const [, unitName] = unit.split(" ");

  return unitName ?? unit;
};
