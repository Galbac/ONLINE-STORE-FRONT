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
  moveToFavorites: (item: CartItemResponse) => Promise<void>;
  setCart: (cart: CartResponse, summary: CartSummaryResponse) => void;
}

const summaryFromCart = (cart: CartResponse): CartSummaryResponse => ({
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

      setCart: (cart: CartResponse, summary: CartSummaryResponse) => {
        set({ cart, summary });
        notifySummary(summary);
      },

      fetchCart: async () => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const set = (patch: Partial<CartState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        set({ isLoading: true, errorMessage: null });
        try {
          const [cart, summary] = await Promise.all([
            cartApi.get(),
            cartApi.getSummary(),
          ]);
          set({ cart, summary, isLoading: false });
          if (storeId === useStoreBranch.getState().selectedStore?.id) notifySummary(summary);
        } catch {
          set({ isLoading: false });
        }
      },

      addItem: async ({product_id, quantity}) => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const set = (patch: Partial<CartState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        set({ pendingAction: 'add-' + product_id, errorMessage: null });
        try {
          const res = await cartApi.addItem({ product_id, quantity });
          const nextSummary = await cartApi.getSummary().catch(() => summaryFromCart(res.cart));

          set({
            cart: res.cart,
            summary: nextSummary,
            pendingAction: null,
          });

          if (storeId === useStoreBranch.getState().selectedStore?.id) notifySummary(nextSummary);
          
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
          const nextSummary = await cartApi.getSummary().catch(() => summaryFromCart(response.cart));

          set({
            cart: response.cart,
            summary: nextSummary,
            pendingAction: null,
          });
          if (storeId === useStoreBranch.getState().selectedStore?.id) notifySummary(nextSummary);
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
        const set = (patch: Partial<CartState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        set({ pendingAction: 'delete-' + cartItemId, errorMessage: null });

        try {
          const response = await cartApi.deleteItem(cartItemId);
          const nextSummary = await cartApi.getSummary().catch(() => summaryFromCart(response.cart));

          set({
            cart: response.cart,
            summary: nextSummary,
            pendingAction: null,
          });
          if (storeId === useStoreBranch.getState().selectedStore?.id) notifySummary(nextSummary);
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
        const set = (patch: Partial<CartState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        set({ pendingAction: 'clear', errorMessage: null });
        try {
          const res = await cartApi.clear();
          const summary = await cartApi.getSummary().catch(() => emptyCartSummaryResponse);
          set({
            cart: res.cart,
            summary,
            pendingAction: null,
          });
          if (storeId === useStoreBranch.getState().selectedStore?.id) notifySummary(summary);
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
        const set = (patch: Partial<CartState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        set({ pendingAction: 'promo-apply', errorMessage: null });
        try {
          const response = await cartApi.applyPromoCodeToCart({ code });
          const nextSummary = summaryFromCart(response.cart);
          set({
            cart: response.cart,
            summary: nextSummary,
            pendingAction: null,
          });
          
          if (storeId === useStoreBranch.getState().selectedStore?.id) notifySummary(nextSummary);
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
        const set = (patch: Partial<CartState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        set({ pendingAction: 'promo-remove', errorMessage: null });
        try {
          const response = await cartApi.removePromoCode();
          const nextSummary = summaryFromCart(response.cart);
          set({
            cart: response.cart,
            summary: nextSummary,
            pendingAction: null,
          });
          
          if (storeId === useStoreBranch.getState().selectedStore?.id) notifySummary(nextSummary);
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

      moveToFavorites: async (item: CartItemResponse) => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const set = (patch: Partial<CartState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        set({ pendingAction: 'fav-' + item.id });
        try {
          await favoriteApi.add(item.product_id);
          if (storeId === useStoreBranch.getState().selectedStore?.id) notifyFavoritesChanged();
          if (storeId === useStoreBranch.getState().selectedStore?.id) await get().removeItem(item.id, item.name);
          
        } catch {
          set({ pendingAction: null });
          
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
