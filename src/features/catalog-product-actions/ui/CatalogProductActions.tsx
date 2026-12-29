"use client";

import { toast } from "sonner";
import { extractErrorMessage } from "@/shared/api";

import { useEffect, useId, useState, useTransition } from "react";
import { Heart, Minus, Plus, ShoppingCart } from "lucide-react";
import { cartApi, getDecreasedQuantity, getStockLimit, useCartStore, type CartResponse } from "@/entities/cart";
import { useStoreBranch } from "@/entities/delivery";
import { useFavoritesStore, useFavoritesHydrated } from "@/entities/favorite";
import { cn } from "@/shared/config";
import { getStoredAccessToken, getStoredRefreshToken } from "@/shared/ui";

interface CatalogCartButtonProps {
  productId: number;
  productName: string;
  initialInCart: boolean;
  minQuantity?: number | string | null | undefined;
  quantityStep?: number | string | null | undefined;
  unit?: string | null | undefined;
  className?: string;
  showText?: boolean;
}

export const CatalogCartButton = ({
  initialInCart,
  productId,
  productName,
  minQuantity,
  quantityStep,
  unit,
  className,
  showText = false,
}: CatalogCartButtonProps) => {
  const selectedStoreId = useStoreBranch((state) => state.selectedStore?.id);
  const storedItem = useCartStore((state) => state.cart.items.find((item) => item.product_id === productId));
  const isCartLoading = useCartStore((state) => state.isLoading);
  const step = quantityStep ? Number(quantityStep) : 1;
  const minQty = minQuantity ? Number(minQuantity) : (Number.isFinite(step) && step > 0 ? step : 1);
  const [quantity, setQuantity] = useState<number>(initialInCart ? Number(storedItem?.quantity ?? minQty) : 0);
  const [cartItemId, setCartItemId] = useState<number | null>(storedItem?.id ?? null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (isCartLoading) return;
    setQuantity(storedItem ? Number(storedItem.quantity) : 0);
    setCartItemId(storedItem?.id ?? null);
  }, [storedItem, isCartLoading]);

  const syncCart = (cart: CartResponse, previous: CartResponse) => {
    if (selectedStoreId !== useStoreBranch.getState().selectedStore?.id) return false;
    useCartStore.getState().setCart(cart, previous);
    return true;
  };

  const checkAuth = (): boolean => {
    const hasSession = Boolean(getStoredAccessToken() || getStoredRefreshToken());
    if (!hasSession) {
      if (typeof window !== "undefined") {
        window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      }
      return false;
    }
    return true;
  };

  const handleAddToCart = (): void => {
    if (!checkAuth()) return;

    const qty = minQty;
    const finalQuantity = Number.isFinite(qty) && qty > 0 ? (Math.round(qty * 1000) / 1000) : 1;

    startTransition(async () => {
      const previous = useCartStore.getState().cart;
      try {
        const response = await cartApi.addItem({
          product_id: productId,
          quantity: finalQuantity,
        });
        if (!syncCart(response.cart, previous)) return;
        const matched = response.cart.items.find((it) => it.product_id === productId);
        if (matched) {
          setCartItemId(matched.id);
          setQuantity(Number(matched.quantity));
        } else {
          setQuantity(finalQuantity);
        }
      } catch (error) {
        setQuantity(0);
        const msg = extractErrorMessage(error, "Не удалось добавить товар в корзину");
        toast.error(msg);
      }
    });
  };

  const triggerHaptic = () => {
    if (typeof window !== "undefined" && "vibrate" in navigator) {
      try { navigator.vibrate(15); } catch (_) {}
    }
  };

  const limitId = useId();
  const limit = getStockLimit(quantity, step, storedItem?.stock_quantity, unit ?? storedItem?.unit ?? "");

  const handleIncrement = (): void => {
    if (limit) return;
    if (!checkAuth()) return;
    triggerHaptic();
    const prevQty = quantity;
    const nextQty = (Math.round(quantity * 1000) + Math.round(step * 1000)) / 1000;
    setQuantity(nextQty); // Optimistic instant update

    startTransition(async () => {
      const previous = useCartStore.getState().cart;
      try {
        if (cartItemId) {
          const response = await cartApi.updateItem(cartItemId, { quantity: nextQty });
          if (!syncCart(response.cart, previous)) return;
        } else {
          const response = await cartApi.addItem({ product_id: productId, quantity: step });
          if (!syncCart(response.cart, previous)) return;
          const matched = response.cart.items.find((it) => it.product_id === productId);
          if (matched) setCartItemId(matched.id);
        }
      } catch (error) {
        setQuantity(prevQty); // Rollback on error
        const msg = extractErrorMessage(error, "Не удалось увеличить количество");
        toast.error(msg);
      }
    });
  };

  const handleDecrement = (): void => {
    if (!checkAuth()) return;
    triggerHaptic();
    const prevQty = quantity;
    const nextQty = getDecreasedQuantity(quantity, step, minQty, storedItem?.stock_quantity);
    const isRemove = nextQty === 0 || nextQty < minQty;
    setQuantity(isRemove ? 0 : nextQty); // Optimistic instant update

    startTransition(async () => {
      const previous = useCartStore.getState().cart;
      try {
        if (isRemove) {
          if (cartItemId) {
            const response = await cartApi.deleteItem(cartItemId);
            if (!syncCart(response.cart, previous)) return;
            setCartItemId(null);
          }
        } else {
          if (cartItemId) {
            const response = await cartApi.updateItem(cartItemId, { quantity: nextQty });
            if (!syncCart(response.cart, previous)) return;
          }
        }
      } catch (error) {
        setQuantity(prevQty); // Rollback on error
        const msg = extractErrorMessage(error, "Не удалось изменить количество");
        toast.error(msg);
      }
    });
  };

  if (quantity > 0) {
    const unitLabel = unit ? ` ${unit}` : "";
    return (
      <div
        className={cn(
          "flex h-9 sm:h-9.5 items-center justify-between rounded-xl bg-emerald-600 px-1.5 text-white shadow-xs shadow-emerald-700/20 transition-all select-none min-w-[96px] sm:min-w-[108px] shrink-0",
          showText && "h-12 px-2.5 min-w-[140px] text-sm",
          className,
          limit && "grid h-auto grid-cols-[auto_minmax(0,1fr)_auto] gap-y-0.5 bg-amber-50 py-1 text-amber-950 ring-1 ring-amber-300 ring-inset sm:h-auto",
          isPending && "opacity-75 cursor-wait",
        )}
      >
        <button
          type="button"
          disabled={isPending || isCartLoading}
          onClick={handleDecrement}
          className={cn(
            "flex size-6 sm:size-7 items-center justify-center rounded-lg hover:bg-emerald-700 active:scale-90 transition cursor-pointer",
            showText && "size-8",
            limit && "text-slate-800 hover:bg-amber-100",
          )}
          aria-label={`Уменьшить на ${step}${unitLabel} ${productName}`}
        >
          <Minus size={showText ? 16 : 13} />
        </button>
        <span className={cn("text-center text-[11px] sm:text-xs font-extrabold px-1 tracking-tight whitespace-nowrap", showText && "text-sm font-bold px-2")}>
          {quantity.toLocaleString("ru-RU", { maximumFractionDigits: 3 })}{unitLabel}
        </span>
        <button
          type="button"
          disabled={isPending || isCartLoading || !!limit}
          aria-describedby={limit ? limitId : undefined}
          onClick={handleIncrement}
          className={cn(
            "flex size-6 sm:size-7 items-center justify-center rounded-lg hover:bg-emerald-700 active:scale-90 transition cursor-pointer",
            showText && "size-8",
            limit && "cursor-not-allowed text-slate-400 hover:bg-transparent active:scale-100",
          )}
          aria-label={`Увеличить на ${step}${unitLabel} ${productName}`}
        >
          <Plus size={showText ? 16 : 13} />
        </button>
        {limit && (
          <span id={limitId} role="status" className="col-span-full text-center text-[11px] leading-tight font-semibold text-balance text-amber-900">
            {limit.label}
          </span>
        )}
      </div>
    );
  }

  return (
    <button
      className={cn(
        "inline-flex h-9 sm:h-9.5 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 sm:px-3.5 text-xs font-bold text-white shadow-sm shadow-emerald-700/20 transition-all hover:bg-emerald-700 active:scale-95 select-none shrink-0 cursor-pointer",
        showText && "h-12 px-6 w-auto gap-2.5 text-sm font-bold shadow-md shadow-emerald-600/20 hover:scale-[1.02]",
        className,
        isPending && "cursor-wait opacity-70",
      )}
      type="button"
      disabled={isPending || isCartLoading}
      onClick={handleAddToCart}
      aria-label={`Добавить ${productName} в корзину`}
    >
      <ShoppingCart size={15} className="shrink-0" />
      <span>В корзину</span>
    </button>
  );
};

interface CatalogFavoriteButtonProps {
  productId: number;
  productName: string;
  initialFavorite?: boolean;
  className?: string;
}

export const CatalogFavoriteButton = ({
  initialFavorite = false,
  productId,
  productName,
  className,
}: CatalogFavoriteButtonProps) => {
  const isFavorite = useFavoritesHydrated(
    (state) => state.items.some((it) => it.id === productId),
    initialFavorite,
  );
  const toggleFavoriteById = useFavoritesStore((state) => state.toggleFavoriteById);
  const [isPending, startTransition] = useTransition();

  const handleToggleFavorite = (e: React.MouseEvent): void => {
    e.preventDefault();
    e.stopPropagation();

    startTransition(async () => {
      const ok = await toggleFavoriteById(productId, productName);
      const { errorMessage } = useFavoritesStore.getState();
      if (!ok && errorMessage) toast.error(errorMessage);
    });
  };

  return (
    <button
      className={cn(
        "flex size-7 sm:size-9 items-center justify-center rounded-full bg-white/95 text-slate-400 shadow-sm backdrop-blur-md transition-all hover:scale-110 hover:bg-rose-50 hover:text-rose-500 active:scale-95 cursor-pointer",
        isFavorite && "text-rose-500",
        isPending && "cursor-wait opacity-70",
        className,
      )}
      type="button"
      disabled={isPending}
      onClick={handleToggleFavorite}
      aria-pressed={isFavorite}
      aria-label={
        isFavorite ? `Убрать ${productName} из избранного` : `Добавить ${productName} в избранное`
      }
    >
      <Heart fill={isFavorite ? "currentColor" : "none"} size={15} className="sm:w-[18px] sm:h-[18px]" />
    </button>
  );
};
