"use client";

import { toast } from "sonner";

import { useStoreBranch } from "@/entities/delivery";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { safeJsonStorage } from "@/shared/lib/safe-storage";
import { cartApi } from "../api/cartApi";
import { favoriteApi } from "@/entities/favorite";
import type {
  CartItemResponse,
  CartResponse,
  CartSummaryResponse,
} from "../types";
import { emptyCartResponse, emptyCartSummaryResponse } from "../lib/emptyCart";
import { notifyCartChanged } from "@/shared/lib/cart-events";
import { notifyFavoritesChanged } from "@/shared/lib/favorite-events";
import { useIsHydrated } from "@/shared/lib/hooks";
import { extractErrorMessage } from "@/shared/api";

export interface CartState {
  cart: CartResponse;
  summary: CartSummaryResponse;
  freeDeliveryThreshold: number | null;
  isLoading: boolean;
  pendingAction: string | null;
  errorMessage: string | null;
  _hasHydrated: boolean;

  setHasHydrated: (hydrated: boolean) => void;
  setFreeDeliveryThreshold: (threshold: number | null) => void;
  fetchCart: () => Promise<void>;
  addItem: (params: {
    product_id: number;
    quantity: number | string;
    name?: string;
  }) => Promise<boolean>;
  updateQuantity: (
    cartItemId: number,
    quantity: number,
    item?: CartItemResponse,
  ) => Promise<void>;
  removeItem: (cartItemId: number, productName?: string) => Promise<void>;
  clearCart: () => Promise<void>;
  applyPromoCode: (code: string) => Promise<{ success: boolean; message: string }>;
  removePromoCode: () => Promise<{ success: boolean; message: string }>;
  addToFavorites: (item: CartItemResponse) => Promise<void>;
  setCart: (cart: CartResponse, previous?: CartResponse) => void | Promise<void>;
}

export const summaryFromCart = (cart: CartResponse): CartSummaryResponse => ({
  items_count: cart.items_count,
  total_quantity: cart.total_quantity,
  subtotal: cart.subtotal,
  discount_amount: cart.discount_amount,
  promo_discount_amount: cart.promo_discount_amount,
  delivery_price: cart.delivery_price ?? null,
  final_price: cart.final_price,
  has_warnings: cart.warnings.length > 0 || Boolean(cart.promo_code_invalid),
  warnings_count: cart.warnings.length + Number(Boolean(cart.promo_code_invalid)),
  promo_code: cart.promo_code?.code ?? null,
});

const notifySummary = (summary: CartSummaryResponse) => {
  notifyCartChanged({ itemsCount: summary.items_count, finalPrice: summary.final_price });
};

export const useCartStore = create<CartState>()(
  persist(
    (setState, get) => {
      const set = setState;
      let latestRead = 0;
      return {
      cart: emptyCartResponse,
      summary: emptyCartSummaryResponse,
      freeDeliveryThreshold: null,
      isLoading: false,
      pendingAction: null,
      errorMessage: null,
      _hasHydrated: false,

      setHasHydrated: (hydrated: boolean) => {
        set({ _hasHydrated: hydrated });
      },

      setFreeDeliveryThreshold: (threshold: number | null) => {
        if (threshold === null || (Number.isFinite(threshold) && threshold >= 0)) {
          set({ freeDeliveryThreshold: threshold });
        }
      },

      setCart: (cart, previous) => {
        // Overlapping writes can finish in reverse order. Only the server knows their final result.
        if (previous && previous !== get().cart) {
          return get().fetchCart();
        }
        const summary = summaryFromCart(cart);
        set({ cart, summary, isLoading: false });
        notifySummary(summary);
      },

      fetchCart: async () => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const request = ++latestRead;
        const previous = get().cart;
        const isCurrent = () => request === latestRead && storeId === useStoreBranch.getState().selectedStore?.id;
        set({ isLoading: true, errorMessage: null });
        try {
          const cart = await cartApi.get();
          if (isCurrent() && previous === get().cart) get().setCart(cart);
        } catch {
          // A background refresh must preserve the last confirmed cart.
        } finally {
          if (isCurrent() && get().isLoading) set({ isLoading: false });
        }
      },

      addItem: async ({product_id, quantity}) => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const previous = get().cart;
        const set = (patch: Partial<CartState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        set({ pendingAction: 'add-' + product_id, errorMessage: null });
        try {
          const res = await cartApi.addItem({ product_id, quantity });
          set({ pendingAction: null });
          if (storeId === useStoreBranch.getState().selectedStore?.id) await get().setCart(res.cart, previous);

          return true;
        } catch (error: unknown) {
          const msg = extractErrorMessage(error, "Не удалось добавить товар в корзину");
          set({
            pendingAction: null,
            errorMessage: msg,
          });
          toast.error(msg);
          return false;
        }
      },

      updateQuantity: async (cartItemId: number, quantity: number, item?: CartItemResponse) => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const previous = get().cart;
        const set = (patch: Partial<CartState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        if (quantity <= 0) {
          return get().removeItem(cartItemId, item?.name);
        }

        set({ pendingAction: 'quantity-' + cartItemId, errorMessage: null });

        try {
          const normalizedQty = Number.isInteger(quantity)
            ? quantity
            : Number(quantity.toFixed(3));
          const response = await cartApi.updateItem(cartItemId, {
            quantity: normalizedQty,
          });
          set({ pendingAction: null });
          if (storeId === useStoreBranch.getState().selectedStore?.id) await get().setCart(response.cart, previous);
        } catch (error: unknown) {
          const msg = extractErrorMessage(error, "Не удалось обновить количество");
          set({
            pendingAction: null,
            errorMessage: msg,
          });
          toast.error(msg);
        }
      },

      removeItem: async (cartItemId: number, _productName?: string) => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const previous = get().cart;
        const set = (patch: Partial<CartState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        set({ pendingAction: 'delete-' + cartItemId, errorMessage: null });

        try {
          const response = await cartApi.deleteItem(cartItemId);
          set({ pendingAction: null });
          if (storeId === useStoreBranch.getState().selectedStore?.id) await get().setCart(response.cart, previous);
        } catch (error: unknown) {
          const msg = extractErrorMessage(error, "Не удалось удалить товар");
          set({
            pendingAction: null,
            errorMessage: msg,
          });
          toast.error(msg);
        }
      },

      clearCart: async () => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const previous = get().cart;
        const set = (patch: Partial<CartState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        set({ pendingAction: 'clear', errorMessage: null });
        try {
          const res = await cartApi.clear();
          set({ pendingAction: null });
          if (storeId === useStoreBranch.getState().selectedStore?.id) await get().setCart(res.cart, previous);
        } catch (error: unknown) {
          const msg = extractErrorMessage(error, "Не удалось очистить корзину");
          set({
            pendingAction: null,
            errorMessage: msg,
          });
          toast.error(msg);
        }
      },

      applyPromoCode: async (code: string) => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const previous = get().cart;
        const set = (patch: Partial<CartState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        set({ pendingAction: 'promo-apply', errorMessage: null });
        try {
          const response = await cartApi.applyPromoCodeToCart({ code });
          set({ pendingAction: null });
          if (storeId === useStoreBranch.getState().selectedStore?.id) await get().setCart(response.cart, previous);
          return { success: true, message: response.message || "Промокод применен" };
        } catch (error: unknown) {
          const message = extractErrorMessage(error, "Не удалось применить промокод");
          set({
            pendingAction: null,
            errorMessage: message,
          });
          toast.error(message);
          return { success: false, message };
        }
      },

      removePromoCode: async () => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const previous = get().cart;
        const set = (patch: Partial<CartState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        set({ pendingAction: 'promo-remove', errorMessage: null });
        try {
          const response = await cartApi.removePromoCode();
          set({ pendingAction: null });
          if (storeId === useStoreBranch.getState().selectedStore?.id) await get().setCart(response.cart, previous);
          return { success: true, message: response.message || "Промокод удален" };
        } catch (error: unknown) {
          const message = extractErrorMessage(error, "Не удалось удалить промокод");
          set({
            pendingAction: null,
            errorMessage: message,
          });

          return { success: false, message };
        }
      },

      addToFavorites: async (item: CartItemResponse) => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const set = (patch: Partial<CartState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        set({ pendingAction: 'fav-' + item.id, errorMessage: null });
        try {
          await favoriteApi.add(item.product_id);
          if (storeId !== useStoreBranch.getState().selectedStore?.id) return;
          notifyFavoritesChanged();
          set({ pendingAction: null });
        } catch (error) {
          set({
            pendingAction: null,
            errorMessage: extractErrorMessage(error, "Не удалось добавить товар в избранное"),
          });
        }
      },
      };
    },
    {
      name: "pobeda_cart_store",
      storage: safeJsonStorage(),
      version: 2,
      migrate: () => ({}),
      partialize: () => ({}),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    },
  ),
);

export function useCartHydrated<T>(selector: (state: CartState) => T, fallback: T): T {
  const isHydrated = useIsHydrated();
  const storeValue = useCartStore(selector);
  return isHydrated ? storeValue : fallback;
}
