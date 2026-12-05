"use client";

import { toast } from "sonner";
import { extractErrorMessage } from "@/shared/api";


import { useState, useTransition } from "react";
import { Heart, Minus, Plus, ShoppingCart } from "lucide-react";
import { cartApi, useCartStore } from "@/entities/cart";
import { useStoreBranch } from "@/entities/delivery";
import { StockAlertButton } from "@/features/catalog-product-actions";
import { useFavoritesStore, useFavoritesHydrated } from "@/entities/favorite";
import { cn } from "@/shared/config";
import { notifyCartChanged } from "@/shared/lib/cart-events";
import { toPriceFormat } from "@/shared/lib/format";

interface ProductPurchaseActionsProps {
  productId: number;
  productName: string;
  price: string;
  oldPrice?: string | null | undefined;
  discountPercent?: number | null | undefined;
  minQuantity: string;
  quantityStep: string;
  stockQuantity: string;
  unit: string;
  isAvailable: boolean;
  initialFavorite: boolean;
}

export const ProductPurchaseActions = ({
  discountPercent,
  initialFavorite,
  isAvailable,
  minQuantity,
  oldPrice,
  price,
  productId,
  productName,
  quantityStep,
  stockQuantity,
  unit,
}: ProductPurchaseActionsProps) => {
  const step = toPositiveNumber(quantityStep, 1);
  const min = toPositiveNumber(minQuantity, step);
  const stock = toPositiveNumber(stockQuantity, 0);
  const [quantity, setQuantity] = useState(min);
  const isFavorite = useFavoritesHydrated(
    (state) => state.items.some((it) => it.id === productId),
    initialFavorite,
  );
  const toggleFavoriteById = useFavoritesStore((state) => state.toggleFavoriteById);
  const [isCartPending, startCartTransition] = useTransition();
  const [isFavoritePending, startFavoriteTransition] = useTransition();

  const currentTotal = calculateTotal(price, quantity);
  const currentOldTotal = oldPrice ? calculateTotal(oldPrice, quantity) : null;



  const canDecrease = quantity - step >= min;
  const canIncrease = isAvailable && quantity + step <= stock;

  const handleDecrease = (): void => {
    if (canDecrease) {
      setQuantity((currentQuantity) => {
        const curGrams = Math.round(currentQuantity * 1000);
        const stepGrams = Math.round(step * 1000);
        return Math.max(min, (curGrams - stepGrams) / 1000);
      });
    }
  };

  const handleIncrease = (): void => {
    if (canIncrease) {
      setQuantity((currentQuantity) => {
        const curGrams = Math.round(currentQuantity * 1000);
        const stepGrams = Math.round(step * 1000);
        return (curGrams + stepGrams) / 1000;
      });
    }
  };

  const handleAddToCart = (): void => {
    const storeId = useStoreBranch.getState().selectedStore?.id;
    startCartTransition(async () => {
      try {
        const response = await cartApi.addItem({
          product_id: productId,
          quantity: formatQuantityValue(quantity),
        });
        if (storeId === useStoreBranch.getState().selectedStore?.id) {
          useCartStore.setState({ cart: response.cart });
        }
        notifyCartChanged({ itemsCount: response.cart.items_count });
        toast.success(`«${productName}» добавлен в корзину`);
      } catch (error) {
        const msg = extractErrorMessage(error, "Не удалось добавить товар в корзину");
        toast.error(msg);
      }
    });
  };

  const handleToggleFavorite = (): void => {
    startFavoriteTransition(async () => {
      await toggleFavoriteById(productId, productName, {
        price,
        old_price: oldPrice ?? null,
        discount_percent: discountPercent ?? null,
        unit,
        min_quantity: minQuantity,
        quantity_step: quantityStep,
        is_available: isAvailable,
      });
    });
  };

  return (
    <div className="space-y-5">
      {/* Dynamic Price Block calculated per selected quantity */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-100 bg-gradient-to-r from-emerald-50/70 to-teal-50/40 p-5 shadow-2xs">
        <div>
          <div className="flex items-baseline gap-3 flex-wrap">
            <span className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight leading-none">
              {toPriceFormat(currentTotal)}
            </span>
            {currentOldTotal ? (
              <span className="text-lg text-slate-400 line-through leading-none font-medium">
                {toPriceFormat(currentOldTotal)}
              </span>
            ) : null}
            {discountPercent ? (
              <span className="rounded-xl bg-gradient-to-r from-rose-500 to-pink-500 px-3 py-1 text-xs font-black text-white shadow-xs">
                -{discountPercent}%
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 text-xs font-semibold text-slate-500">
            Итого за {formatQuantityValue(quantity)} {unitLabel(unit)} (из расчета {toPriceFormat(price)} / {unit})
          </p>
        </div>
        <div className="rounded-xl bg-white/90 border border-emerald-200/60 px-3.5 py-1.5 text-xs font-bold text-emerald-800 shadow-2xs">
          {toPriceFormat(price)} / {unit}
        </div>
      </div>

      {isAvailable ? <div>
        <p className="mb-2 text-xs font-bold text-slate-600 uppercase tracking-wider">Количество для заказа</p>
        <div className="grid gap-3 sm:grid-cols-[170px_minmax(180px,1fr)]">
          <div className="flex h-12 items-center justify-between overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
            <button
              className="grid h-full w-12 place-items-center hover:bg-slate-50 transition active:scale-90 disabled:cursor-not-allowed disabled:opacity-40"
              type="button"
              disabled={!canDecrease || isCartPending}
              onClick={handleDecrease}
              aria-label={`Уменьшить количество ${productName}`}
            >
              <Minus size={18} />
            </button>
            <span className="text-base font-extrabold text-slate-900">
              {formatQuantityValue(quantity)} {unitLabel(unit)}
            </span>
            <button
              className="grid h-full w-12 place-items-center hover:bg-slate-50 transition active:scale-90 disabled:cursor-not-allowed disabled:opacity-40"
              type="button"
              disabled={!canIncrease || isCartPending}
              onClick={handleIncrease}
              aria-label={`Увеличить количество ${productName}`}
            >
              <Plus size={18} />
            </button>
          </div>
          <button
            className={cn(
              "flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm sm:text-base font-bold text-white shadow-sm shadow-emerald-700/20 transition-all hover:bg-emerald-700 hover:scale-[1.01] active:scale-98 disabled:cursor-not-allowed disabled:opacity-55 whitespace-nowrap",
              isCartPending && "cursor-wait opacity-75",
            )}
            type="button"
            disabled={quantity > stock || isCartPending}
            onClick={handleAddToCart}
          >
            <ShoppingCart size={18} />
            {isCartPending ? "Добавление..." : `В корзину • ${toPriceFormat(currentTotal)}`}
          </button>
        </div>
      </div> : <StockAlertButton productId={productId} productName={productName} />}

      <button
        className={cn(
          "flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-base font-bold shadow-2xs transition hover:bg-slate-50 active:scale-98",
          isFavorite ? "text-rose-500 border-rose-200 bg-rose-50/50" : "text-slate-700",
          isFavoritePending && "cursor-wait opacity-75",
        )}
        type="button"
        disabled={isFavoritePending}
        onClick={handleToggleFavorite}
      >
        <Heart fill={isFavorite ? "currentColor" : "none"} size={20} />
        {isFavorite ? "В избранном" : "В избранное"}
      </button>
    </div>
  );
};



const toPositiveNumber = (value: string | number | null | undefined, fallback: number): number => {
  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }

  return parsed;
};

const normalizeQuantity = (value: number): number => {
  return Number(value.toFixed(3));
};

const calculateTotal = (price: string, quantity: number): number => {
  const kopecks = BigInt(Math.round(Number(price) * 100));
  const grams = BigInt(Math.round(quantity * 1000));
  return Number(kopecks * grams) / 100000;
};

const formatQuantityValue = (value: number): string => {
  return Number.isInteger(value) ? String(value) : String(normalizeQuantity(value));
};

const unitLabel = (unit?: string | null): string => {
  if (!unit) return "";
  const firstPart = unit.split(" ")[1];

  return firstPart ?? unit;
};


