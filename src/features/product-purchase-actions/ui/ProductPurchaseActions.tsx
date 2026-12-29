"use client";

import { toast } from "sonner";
import { extractErrorMessage } from "@/shared/api";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Heart, Minus, Plus, ShoppingCart, Trash2 } from "lucide-react";
import { type CartItemResponse, cartApi, getDecreasedQuantity, getStockLimit, StockLimitNotice, useCartHydrated, useCartStore } from "@/entities/cart";
import { useStoreBranch } from "@/entities/delivery";
import { StockAlertButton } from "@/features/catalog-product-actions";
import { useFavoritesStore, useFavoritesHydrated } from "@/entities/favorite";
import { cn, ROUTES } from "@/shared/config";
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
  initialCartItem: CartItemResponse | undefined;
}

export const ProductPurchaseActions = ({
  discountPercent,
  initialFavorite,
  initialCartItem,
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
  const cartItem = useCartHydrated(
    state => state.cart.items.find(item => item.product_id === productId),
    initialCartItem,
  );
  const isCartLoading = useCartHydrated(state => state.isLoading, true);
  const stock = toPositiveNumber(cartItem?.stock_quantity ?? stockQuantity, 0);
  const [draftQuantity, setDraftQuantity] = useState(min);
  const quantity = cartItem ? Number(cartItem.quantity) : draftQuantity;
  const isFavorite = useFavoritesHydrated(
    (state) => state.items.some((it) => it.id === productId),
    initialFavorite,
  );
  const toggleFavoriteById = useFavoritesStore((state) => state.toggleFavoriteById);
  const [isCartPending, startCartTransition] = useTransition();
  const [isFavoritePending, startFavoriteTransition] = useTransition();

  const currentTotal = calculateTotal(price, quantity);
  const currentOldTotal = oldPrice ? calculateTotal(oldPrice, quantity) : null;

  const busy = isCartPending || isCartLoading;
  const decreased = getDecreasedQuantity(quantity, step, min, cartItem?.stock_quantity ?? stockQuantity);
  const belowMinimum = decreased === 0;
  const limit = getStockLimit(quantity, step, stock, unitLabel(unit));
  const limitText = limit?.atStock && !cartItem ? "Вы выбрали весь остаток магазина" : limit?.label;
  const displayQuantity = quantity.toLocaleString("ru-RU", { maximumFractionDigits: 3 });

  const changeQuantity = (delta: number) => {
    if (busy || (delta > 0 && limit)) return;
    const next = delta < 0 ? decreased : normalizeQuantity(quantity + delta);
    if (!cartItem) {
      setDraftQuantity(Math.max(min, next));
      return;
    }
    startCartTransition(async () => {
      await useCartStore.getState().updateQuantity(cartItem.id, next < min ? 0 : next, cartItem);
    });
  };

  const handleAddToCart = (): void => {
    if (busy || cartItem || quantity > stock) return;
    const storeId = useStoreBranch.getState().selectedStore?.id;
    startCartTransition(async () => {
      try {
        const previous = useCartStore.getState().cart;
        const response = await cartApi.addItem({
          product_id: productId,
          quantity: normalizeQuantity(quantity),
        });
        if (storeId !== useStoreBranch.getState().selectedStore?.id) return;
        useCartStore.getState().setCart(response.cart, previous);
        setDraftQuantity(min);
        toast.success(`«${productName}» добавлен в корзину`);
      } catch (error) {
        const msg = extractErrorMessage(error, "Не удалось добавить товар в корзину");
        toast.error(msg);
      }
    });
  };

  const handleToggleFavorite = (): void => {
    startFavoriteTransition(async () => {
      const ok = await toggleFavoriteById(productId, productName, {
        price,
        old_price: oldPrice ?? null,
        discount_percent: discountPercent ?? null,
        unit,
        min_quantity: minQuantity,
        quantity_step: quantityStep,
        is_available: isAvailable,
      });
      const { errorMessage } = useFavoritesStore.getState();
      if (!ok && errorMessage) toast.error(errorMessage);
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
              <span className="rounded-xl bg-gradient-to-r from-rose-500 to-pink-700 px-3 py-1 text-xs font-black text-white shadow-xs">
                -{discountPercent}%
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 text-xs font-semibold text-slate-500">
            Итого за {displayQuantity} {unitLabel(unit)} (из расчета {toPriceFormat(price)} / {unit})
          </p>
        </div>
        <div className="rounded-xl bg-white/90 border border-emerald-200/60 px-3.5 py-1.5 text-xs font-bold text-emerald-800 shadow-2xs">
          {toPriceFormat(price)} / {unit}
        </div>
      </div>

      {isAvailable ? <div>
        <p className="mb-2 text-xs font-bold text-slate-600 uppercase tracking-wider">
          {cartItem ? "В корзине" : "Количество для заказа"}
        </p>
        <div className="grid gap-3 sm:grid-cols-[170px_minmax(180px,1fr)]">
          <div className="flex h-12 items-center justify-between overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
            <button
              className="grid h-full w-12 place-items-center hover:bg-slate-50 transition active:scale-90 disabled:cursor-not-allowed disabled:opacity-40"
              type="button"
              disabled={busy || (!cartItem && belowMinimum)}
              onClick={() => changeQuantity(-step)}
              aria-label={(cartItem && belowMinimum ? "Удалить из корзины " : "Уменьшить количество ") + productName}
            >
              {cartItem && belowMinimum ? <Trash2 size={17} /> : <Minus size={18} />}
            </button>
            <span className="text-base font-extrabold text-slate-900">
              {displayQuantity} {unitLabel(unit)}
            </span>
            <button
              className={cn(
                "grid h-full w-12 place-items-center transition disabled:opacity-40",
                limit ? "cursor-not-allowed text-slate-600" : "hover:bg-slate-50 active:scale-90",
              )}
              type="button"
              disabled={busy || !!limit}
              aria-describedby={limitText ? "product-stock-" + productId : undefined}
              onClick={() => changeQuantity(step)}
              aria-label={`Увеличить количество ${productName}`}
            >
              <Plus size={18} />
            </button>
          </div>
          {cartItem ? (
            <Link
              href={ROUTES.CART}
              className="flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 sm:text-base"
            >
              <ShoppingCart size={18} />
              Перейти в корзину
            </Link>
          ) : (
            <button
              className={cn(
                "flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm sm:text-base font-bold text-white shadow-sm shadow-emerald-700/20 transition-all hover:bg-emerald-700 hover:scale-[1.01] active:scale-98 disabled:cursor-not-allowed disabled:opacity-55 whitespace-nowrap",
                isCartPending && "cursor-wait opacity-75",
              )}
              type="button"
              disabled={quantity > stock || busy}
              onClick={handleAddToCart}
            >
              <ShoppingCart size={18} />
              {isCartPending ? "Добавление..." : `В корзину • ${toPriceFormat(currentTotal)}`}
            </button>
          )}
        </div>
        {limitText && <div id={"product-stock-" + productId} className="mt-2"><StockLimitNotice text={limitText} /></div>}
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
        aria-pressed={isFavorite}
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

const unitLabel = (unit?: string | null): string => {
  if (!unit) return "";
  const firstPart = unit.split(" ")[1];

  return firstPart ?? unit;
};

