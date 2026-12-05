"use client";

import { useStoreBranch } from "@/entities/delivery";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { safeJsonStorage } from "@/shared/lib/safe-storage";
import { favoriteApi } from "../api/favoriteApi";
import { cartApi, useCartStore } from "@/entities/cart";
import type { FavoriteProductResponse } from "../types";
import { notifyFavoritesChanged } from "@/shared/lib/favorite-events";
import { notifyCartChanged } from "@/shared/lib/cart-events";
import { useIsHydrated } from "@/shared/lib/hooks";
import { extractErrorMessage } from "@/shared/api";

export interface FavoriteState {
  items: FavoriteProductResponse[];
  isLoading: boolean;
  pendingProductId: number | null;
  isClearing: boolean;
  isAddingAllToCart: boolean;
  errorMessage: string | null;
  _hasHydrated: boolean;

  setHasHydrated: (hydrated: boolean) => void;
  fetchFavorites: () => Promise<void>;
  addFavorite: (product: FavoriteProductResponse) => Promise<boolean>;
  removeFavorite: (productId: number, productName?: string) => Promise<boolean>;
  toggleFavorite: (product: FavoriteProductResponse) => Promise<boolean>;
  toggleFavoriteById: (productId: number, productName?: string, extra?: Partial<FavoriteProductResponse>) => Promise<boolean>;
  clearFavorites: () => Promise<void>;
  addAllToCart: () => Promise<{ addedCount: number; failedCount: number }>;
  isFavorite: (productId: number) => boolean;
  setItems: (items: FavoriteProductResponse[]) => void;
}

export const useFavoritesStore = create<FavoriteState>()(
  persist(
    (setState, get) => {
      const set = setState;
      return {
      items: [],
      isLoading: false,
      pendingProductId: null,
      isClearing: false,
      isAddingAllToCart: false,
      errorMessage: null,
      _hasHydrated: false,

      setHasHydrated: (hydrated: boolean) => {
        set({ _hasHydrated: hydrated });
      },

      setItems: (items: FavoriteProductResponse[]) => {
        set({ items });
        notifyFavoritesChanged({ itemsCount: items.length });
      },

      isFavorite: (productId: number): boolean => {
        return get().items.some((it) => it.id === productId);
      },

      fetchFavorites: async () => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const set = (patch: Partial<FavoriteState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        set({ isLoading: true, errorMessage: null });
        try {
          const items = new Map<number, FavoriteProductResponse>();
          let page = 1;
          let pages = 1;
          do {
            const response = await favoriteApi.getList({ page, limit: 100 });
            if (storeId !== useStoreBranch.getState().selectedStore?.id) return;
            response.items.forEach(item => items.set(item.id, item));
            pages = response.pages;
            page += 1;
            if (response.items.length === 0) break;
          } while (page <= pages);
          const nextItems = [...items.values()];
          set({ items: nextItems, isLoading: false });
          if (storeId === useStoreBranch.getState().selectedStore?.id) notifyFavoritesChanged({ itemsCount: nextItems.length });
        } catch (error) {
          set({ isLoading: false, errorMessage: extractErrorMessage(error, "Не удалось загрузить избранное. Попробуйте снова.") });
        }
      },

      addFavorite: async (product: FavoriteProductResponse) => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const set = (patch: Partial<FavoriteState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        const prevItems = get().items;
        if (prevItems.some((it) => it.id === product.id)) {
          return true;
        }

        // Optimistic update
        const nextItems = [product, ...prevItems];
        set({ items: nextItems, pendingProductId: product.id, errorMessage: null });
        notifyFavoritesChanged({ itemsCount: nextItems.length });

        try {
          await favoriteApi.add(product.id);
          set({ pendingProductId: null });
          await get().fetchFavorites();
          return true;
        } catch (error: unknown) {
          set({ items: prevItems, pendingProductId: null, errorMessage: extractErrorMessage(error, "Не удалось добавить в избранное") });
          if (storeId === useStoreBranch.getState().selectedStore?.id) notifyFavoritesChanged({ itemsCount: prevItems.length });
          return false;
        }
      },

      removeFavorite: async (productId: number, _productName?: string) => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const set = (patch: Partial<FavoriteState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        const prevItems = get().items;
                
        // Optimistic removal
        const nextItems = prevItems.filter((it) => it.id !== productId);
        set({ items: nextItems, pendingProductId: productId, errorMessage: null });
        notifyFavoritesChanged({ itemsCount: nextItems.length });

        try {
          await favoriteApi.remove(productId);
          set({ pendingProductId: null });
          return true;
        } catch (error: unknown) {
          set({ items: prevItems, pendingProductId: null, errorMessage: extractErrorMessage(error, "Не удалось удалить из избранного") });
          return false;
        }
      },

      toggleFavorite: async (product: FavoriteProductResponse) => {
        if (get().isFavorite(product.id)) {
          return get().removeFavorite(product.id, product.name);
        } else {
          return get().addFavorite(product);
        }
      },

      toggleFavoriteById: async (productId: number, productName?: string, extra?: Partial<FavoriteProductResponse>) => {
        if (get().isFavorite(productId)) {
          return get().removeFavorite(productId, productName);
        } else {
          const minimalProduct: FavoriteProductResponse = {
            id: productId,
            name: productName || "Товар",
            slug: extra?.slug ?? `product-${productId}`,
            price: extra?.price ?? "0",
            unit: extra?.unit ?? "шт",
            product_type: extra?.product_type ?? "simple",
            is_available: extra?.is_available ?? true,
            stock_display: extra?.stock_display ?? "В наличии",
            ...extra,
          };
          return get().addFavorite(minimalProduct);
        }
      },

      clearFavorites: async () => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const set = (patch: Partial<FavoriteState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        const prevItems = get().items;
        if (prevItems.length === 0) return;

        set({ isClearing: true, errorMessage: null, items: [] });
        notifyFavoritesChanged({ itemsCount: 0 });

        try {
          await Promise.all(
            prevItems.map((prod) => favoriteApi.remove(prod.id).catch(() => null)),
          );
          set({ isClearing: false });
        } catch {
          set({ isClearing: false });
        }
      },

      addAllToCart: async () => {
        const storeId = useStoreBranch.getState().selectedStore?.id;
        const set = (patch: Partial<FavoriteState>) => {
          if (storeId === useStoreBranch.getState().selectedStore?.id) setState(patch);
        };
        const items = get().items;
        if (items.length === 0) {
          return { addedCount: 0, failedCount: 0 };
        }

        set({ isAddingAllToCart: true, errorMessage: null });
        let addedCount = 0;
        let failedCount = 0;
        let latestCartItemsCount = 0;

        for (const item of items) {
          if (storeId !== useStoreBranch.getState().selectedStore?.id) break;
          if (!item.is_available) { failedCount++; continue; }
          try {
            const minimum = Number(item.min_quantity ?? item.quantity_step ?? 1);
            const res = await cartApi.addItem({
              product_id: item.id,
              quantity: Number.isFinite(minimum) && minimum > 0 ? minimum : 1,
            });
            if (storeId === useStoreBranch.getState().selectedStore?.id) {
              useCartStore.setState({ cart: res.cart });
            }
            latestCartItemsCount = res.cart.items_count;
            addedCount++;
          } catch {
            failedCount++;
          }
        }

        set({ isAddingAllToCart: false, errorMessage: failedCount > 0
          ? `Добавлено товаров: ${addedCount}. Не удалось добавить: ${failedCount}. Проверьте наличие и повторите попытку.`
          : null });

        if (latestCartItemsCount > 0) {
          if (storeId === useStoreBranch.getState().selectedStore?.id) notifyCartChanged({ itemsCount: latestCartItemsCount });
        }

        return { addedCount, failedCount };
      },
      };
    },
    {
      name: "pobeda_favorites_store",
      storage: safeJsonStorage(),
      version: 1,
      migrate: () => ({}),
      partialize: () => ({}),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    },
  ),
);

/**
 * Hydration-safe selector for useFavoritesStore to eliminate Next.js Hydration Mismatch.
 */
export function useFavoritesHydrated<T>(
  selector: (state: FavoriteState) => T,
  fallback: T,
): T {
  const isHydrated = useIsHydrated();
  const storeValue = useFavoritesStore(selector);
  return isHydrated ? storeValue : fallback;
}
