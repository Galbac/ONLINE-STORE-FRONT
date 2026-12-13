"use client";

import { useModalFocus } from "@/shared/lib/useModalFocus";

import { useStoreBranch, type DeliveryOptionsResponse } from "@/entities/delivery";

import { toast } from "sonner";
import { extractErrorMessage } from "@/shared/api";

import { useEffect, useRef, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Minus, Plus, ShoppingBag, Sparkles, Trash2, Truck, X } from "lucide-react";
import { cartApi, useCartStore, type CartResponse } from "@/entities/cart";
import { productApi, type ProductShortResponse } from "@/entities/product";
import { apiClient } from "@/shared/api";
import { ROUTES } from "@/shared/config";
import { CART_CHANGED_EVENT, notifyCartChanged } from "@/shared/lib/cart-events";
import { toPriceFormat } from "@/shared/lib/format";
import { isAccessTokenValid } from "@/shared/lib/auth-token";

export const CART_DRAWER_EVENT = "grocerystore:cart-drawer";

export const openCartDrawer = (trigger?: HTMLElement, notice?: string) => {
  if (typeof window !== "undefined") {
    const token = window.localStorage.getItem("access_token") ?? window.sessionStorage.getItem("access_token");
    if (!token || !isAccessTokenValid(token)) {
      return;
    }
    window.dispatchEvent(new CustomEvent(CART_DRAWER_EVENT, { detail: { open: true, trigger, notice } }));
  }
};

export const CartDrawer = () => {
  const selectedStoreId = useStoreBranch((state) => state.selectedStore?.id);
  const [isOpen, setIsOpen] = useState(false);
  const [notice, setNotice] = useState<string>();
  const triggerRef = useRef<HTMLElement | null>(null);
  const dialogRef = useModalFocus<HTMLDivElement>(isOpen, () => setIsOpen(false), true, triggerRef);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const [cart, setCart] = useState<CartResponse | null>(null);
  const [freeDeliveryThreshold, setFreeDeliveryThreshold] = useState<number | null>(null);
  const [suggestedProducts, setSuggestedProducts] = useState<ProductShortResponse[]>([]);
  const [isPending, startTransition] = useTransition();

  const loadCart = async () => {
    const storeId = useStoreBranch.getState().selectedStore?.id;
    try {
      const data = await cartApi.get();
      if (storeId === useStoreBranch.getState().selectedStore?.id) {
        setCart(data);
        useCartStore.setState({ cart: data });
      }
    } catch {
      if (storeId === useStoreBranch.getState().selectedStore?.id) setCart(null);
    }
  };

  useEffect(() => {
    setCart(null);
    if (isOpenRef.current) void loadCart();
    const handleDrawer = (e: Event) => {
      const token = window.localStorage.getItem("access_token") ?? window.sessionStorage.getItem("access_token");
      if (!token || !isAccessTokenValid(token)) {
        window.location.assign(`/login?next=${encodeURIComponent(ROUTES.CART)}`);
        return;
      }
      const detail = (e as CustomEvent<{ open?: boolean; trigger?: HTMLElement; notice?: string }>).detail;
      setNotice(detail?.notice);
      if (detail?.open !== false) {
        triggerRef.current = detail?.trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      }
      setIsOpen(detail?.open ?? true);
      if (detail?.open !== false) {
        void loadCart();
      }
    };

    window.addEventListener(CART_DRAWER_EVENT, handleDrawer);
    const handleCartChange = () => {
      if (isOpenRef.current) void loadCart();
    };
    window.addEventListener(CART_CHANGED_EVENT, handleCartChange);

    return () => {
      window.removeEventListener(CART_DRAWER_EVENT, handleDrawer);
      window.removeEventListener(CART_CHANGED_EVENT, handleCartChange);
    };
  }, [selectedStoreId]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setFreeDeliveryThreshold(null);
    setSuggestedProducts([]);
    apiClient.get<DeliveryOptionsResponse>("/api/delivery/options")
      .then(({ delivery }) => {
        if (!active || !delivery?.enabled || delivery.free_from_amount == null) return;
        const threshold = Number(delivery.free_from_amount);
        if (Number.isFinite(threshold) && threshold >= 0) setFreeDeliveryThreshold(threshold);
      })
      .catch(() => {});
    productApi.getPopular()
      .then(({ items }) => {
        if (active) setSuggestedProducts(items);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [isOpen, selectedStoreId]);

  const handleUpdateQty = (itemId: number, newQty: number) => {
    startTransition(async () => {
      try {
        if (newQty <= 0) {
          const res = await cartApi.deleteItem(itemId);
          setCart(res.cart);
          notifyCartChanged({ itemsCount: res.cart.items_count });
        } else {
          const normalized = Math.round(newQty * 1000) / 1000;
          const res = await cartApi.updateItem(itemId, { quantity: normalized });
          setCart(res.cart);
          notifyCartChanged({ itemsCount: res.cart.items_count });
        }
      } catch (error) {
        const msg = extractErrorMessage(error, "Не удалось изменить количество");
        toast.error(msg);
      }
    });
  };

  const handleRemove = (itemId: number) => {
    startTransition(async () => {
      try {
        const res = await cartApi.deleteItem(itemId);
        setCart(res.cart);
        notifyCartChanged({ itemsCount: res.cart.items_count });
      } catch (error) {
        const msg = extractErrorMessage(error, "Не удалось удалить товар из корзины");
        toast.error(msg);
      }
    });
  };

  const handleQuickAdd = (product: ProductShortResponse) => {
    if (typeof window !== "undefined" && "vibrate" in navigator) {
      try { navigator.vibrate(15); } catch (_) {}
    }
    startTransition(async () => {
      try {
        const res = await cartApi.addItem({ product_id: product.id, quantity: Number(product.min_quantity ?? product.quantity_step ?? 1) });
        setCart(res.cart);
        notifyCartChanged({ itemsCount: res.cart.items_count });
      } catch (error) {
        const msg = extractErrorMessage(error, "Не удалось добавить товар в корзину");
        toast.error(msg);
      }
    });
  };

  if (!isOpen) return null;
  const currentToken = typeof window !== "undefined"
    ? (window.localStorage.getItem("access_token") ?? window.sessionStorage.getItem("access_token"))
    : null;
  if (!currentToken || !isAccessTokenValid(currentToken)) {
    return null;
  }

  const items = cart?.items ?? [];
  const cartProductIds = new Set(items.map((i) => i.product_id));
  const availableSuggestions = suggestedProducts.filter((p) => !cartProductIds.has(p.id) && p.is_available);
  const finalPriceNum = cart ? Number(cart.final_price) : 0;
  const diff = freeDeliveryThreshold !== null ? freeDeliveryThreshold - finalPriceNum : null;
  const progressPercent =
    freeDeliveryThreshold && freeDeliveryThreshold > 0
      ? Math.min(100, Math.max(0, Math.round((finalPriceNum / freeDeliveryThreshold) * 100)))
      : 0;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs animate-in fade-in-0 duration-200">
      <div
        className="fixed inset-0"
        onClick={() => setIsOpen(false)}
        aria-hidden="true"
      />

      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Корзина" className="relative flex h-full w-full max-w-md flex-col bg-white shadow-2xl animate-in slide-in-from-right duration-250">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 p-4 pt-[max(1rem,var(--sat,0px))] [@media(max-height:580px)]:py-2">
          <div className="flex items-center gap-2">
            <ShoppingBag size={20} className="text-emerald-600" />
            <h2 className="text-lg font-bold text-slate-900">Корзина</h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">
              {cart?.items_count ?? 0}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition"
            aria-label="Закрыть корзину"
          >
            <X size={20} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
          {/* Free Delivery Bar */}
          {freeDeliveryThreshold !== null && items.length > 0 ? (
            <div className="rounded-xl bg-emerald-50/60 p-3">
              {diff !== null && diff <= 0 ? (
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-800">
                  <Sparkles size={16} className="text-emerald-600 shrink-0" />
                  Общий порог бесплатной доставки достигнут
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="flex items-center gap-1.5 font-semibold text-emerald-950">
                      <Truck size={14} className="text-emerald-600" />
                      До общего порога:
                    </span>
                    <span className="font-extrabold text-emerald-700">
                      {diff !== null ? toPriceFormat(diff) : ""}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              )}
              <p className="mt-2 text-[11px] text-slate-600">Тариф зоны уточним при оформлении.</p>
            </div>
          ) : null}

          {/* Body Items */}
          {notice && (
            <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm whitespace-pre-line text-amber-950 [overflow-wrap:anywhere]">
              {notice}
            </p>
          )}
          {items.length === 0 ? (
            <div className="flex min-h-full flex-col items-center justify-center text-center p-6">
              <div className="flex size-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 mb-3">
                <ShoppingBag size={32} />
              </div>
              <p className="text-base font-bold text-slate-800">Корзина пуста</p>
              <p className="mt-1 text-xs text-slate-500 max-w-xs">
                Выберите свежие продукты в каталоге, чтобы оформить доставку.
              </p>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="mt-5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700"
              >
                Перейти к покупкам
              </button>
            </div>
          ) : (
            items.map((item) => {
              const quantity = Number(item.quantity);
              const step = Number(item.quantity_step) || 1;
              const nextQuantity = Math.round((quantity + step) * 1000) / 1000;
              const productHref = item.slug ? ROUTES.PRODUCT(item.slug) : `/catalog?search=${encodeURIComponent(item.name)}`;
              return (
                <div
                  key={item.id}
                  className="flex items-center gap-3.5 rounded-xl border border-slate-100 bg-white p-3 shadow-2xs group/card"
                >
                  <Link
                    href={productHref}
                    onClick={() => setIsOpen(false)}
                    className="relative flex size-14 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50 overflow-hidden hover:opacity-90 transition cursor-pointer shadow-2xs"
                    title={item.name}
                  >
                    {item.preview_image_url ? (
                      <Image
                        src={item.preview_image_url}
                        alt={item.name}
                        width={56}
                        height={56}
                        unoptimized
                        className="h-full w-full object-cover transition-transform duration-200 group-hover/card:scale-105"
                      />
                    ) : (
                      <ShoppingBag size={20} className="text-emerald-600/70" />
                    )}
                  </Link>

                  <div className="min-w-0 flex-1">
                    <Link
                      href={productHref}
                      onClick={() => setIsOpen(false)}
                      className="line-clamp-1 text-xs font-bold text-slate-900 hover:text-emerald-700 hover:underline transition cursor-pointer block"
                      title={item.name}
                    >
                      {item.name}
                    </Link>
                    <p className="mt-0.5 text-[11px] font-extrabold text-slate-800">
                      {item.is_available ? toPriceFormat(item.final_price) : "Нет в наличии · не в сумме"}
                    </p>

                  {item.stock_warning && (
                    <p className="mt-1 text-[11px] font-semibold text-amber-600 leading-tight">
                      {item.stock_warning}
                    </p>
                  )}

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex h-9 items-center rounded-lg bg-slate-100 px-1 select-none">
                      <button
                        type="button"
                        aria-label={`Уменьшить количество: ${item.name}`}
                        disabled={isPending || !item.is_available}
                        onClick={() => {
                          const next = Math.max(0, Math.round((quantity - step) * 1000) / 1000);
                          const minimum = Number(item.min_quantity ?? step);
                          handleUpdateQty(item.id, next < minimum ? 0 : next);
                        }}
                        className="flex size-8 items-center justify-center rounded text-slate-600 disabled:opacity-40 hover:bg-white hover:text-slate-900 transition"
                      >
                        <Minus size={12} />
                      </button>
                      <span className="text-xs font-bold px-1.5 text-slate-800 whitespace-nowrap">
                        {quantity.toLocaleString("ru-RU", { maximumFractionDigits: 3 })}{item.unit ? ` ${item.unit}` : ""}
                      </span>
                      <button
                        type="button"
                        aria-label={`Увеличить количество: ${item.name}`}
                        disabled={isPending || !item.is_available || nextQuantity > Number(item.stock_quantity)}
                        onClick={() => handleUpdateQty(item.id, nextQuantity)}
                        className="flex size-8 items-center justify-center rounded text-slate-600 disabled:opacity-40 hover:bg-white hover:text-slate-900 transition"
                      >
                        <Plus size={12} />
                      </button>
                    </div>

                    <button
                      type="button"
                      aria-label={`Удалить из корзины: ${item.name}`}
                      disabled={isPending}
                      onClick={() => handleRemove(item.id)}
                      className="text-slate-400 hover:text-rose-600 transition p-1"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
              );
            })
          )}

          {cart && items.length > 0 && (Number(cart.discount_amount) > 0 || Number(cart.promo_discount_amount) > 0) && (
            <div className="space-y-2 border-t border-slate-100 pt-3">
              <div className="flex items-baseline justify-between text-xs text-slate-600">
                <span>Сумма товаров:</span>
                <span className="font-semibold text-slate-800">{toPriceFormat(cart.subtotal)}</span>
              </div>
              {Number(cart.discount_amount) > 0 && (
                <div className="flex items-baseline justify-between text-xs text-emerald-700">
                  <span>Скидка:</span>
                  <span className="font-bold">-{toPriceFormat(cart.discount_amount)}</span>
                </div>
              )}
              {Number(cart.promo_discount_amount) > 0 && (
                <div className="flex items-baseline justify-between text-xs text-emerald-700">
                  <span>Промокод:</span>
                  <span className="font-bold">-{toPriceFormat(cart.promo_discount_amount)}</span>
                </div>
              )}
            </div>
          )}

          {/* Cross-sell Shelf */}
          {items.length > 0 && availableSuggestions.length > 0 ? (
            <div className="border-t border-slate-100 pt-3">
              <div className="flex items-center gap-1.5 mb-2.5">
                <Sparkles size={14} className="text-amber-500 shrink-0" />
                <span className="text-xs font-bold text-slate-800">Часто забывают добавить:</span>
              </div>
              <div className="flex gap-2.5 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {availableSuggestions.slice(0, 6).map((product) => {
                  const suggestionHref = product.slug ? ROUTES.PRODUCT(product.slug) : `/catalog?search=${encodeURIComponent(product.name)}`;
                  return (
                  <div
                    key={product.id}
                    className="flex flex-col justify-between w-28 shrink-0 rounded-xl border border-slate-200/80 bg-white p-2 shadow-2xs group/sugg"
                  >
                    <Link
                      href={suggestionHref}
                      onClick={() => setIsOpen(false)}
                      className="relative flex h-16 w-full items-center justify-center rounded-lg border border-slate-100 bg-slate-50 overflow-hidden mb-1.5 hover:opacity-90 transition cursor-pointer"
                      title={product.name}
                    >
                      {product.preview_image_url ? (
                        <Image
                          src={product.preview_image_url}
                          alt={product.name}
                          width={64}
                          height={64}
                          unoptimized
                          className="h-full w-full object-cover transition-transform duration-200 group-hover/sugg:scale-105"
                        />
                      ) : (
                        <ShoppingBag size={18} className="text-emerald-600/70" />
                      )}
                    </Link>
                    <Link
                      href={suggestionHref}
                      onClick={() => setIsOpen(false)}
                      className="line-clamp-1 text-[11px] font-bold text-slate-900 leading-tight hover:text-emerald-700 hover:underline transition cursor-pointer block"
                      title={product.name}
                    >
                      {product.name}
                    </Link>
                    <div className="mt-1.5 flex items-center justify-between">
                      <span className="text-xs font-black text-slate-900">
                        {toPriceFormat(product.price)}
                      </span>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleQuickAdd(product)}
                        className="flex size-6 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-xs hover:bg-emerald-700 active:scale-90 transition"
                        aria-label={`Добавить ${product.name}`}
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>

        {/* Footer */}
        {items.length > 0 && cart ? (
          <div className="grid shrink-0 gap-3 border-t border-slate-100 bg-slate-50/50 p-4 pb-[max(1rem,var(--sab,0px))] [@media(max-height:580px)]:grid-cols-2 [@media(max-height:580px)]:gap-2 [@media(max-height:580px)]:pt-2">
            <div className="col-span-full flex items-baseline justify-between gap-1 text-sm font-bold text-slate-900">
              <span>Итого за товары:</span>
              <span className="text-lg font-extrabold text-slate-900">
                {toPriceFormat(cart.final_price)}
              </span>
            </div>

            <Link
              href={ROUTES.CHECKOUT}
              prefetch={false}
              onClick={() => setIsOpen(false)}
              className="flex h-12 w-full items-center [@media(max-height:580px)]:h-11 justify-center gap-2 rounded-xl bg-emerald-600 text-xs font-bold uppercase tracking-wider text-white shadow-sm shadow-emerald-700/20 hover:bg-emerald-700 active:scale-98 transition"
            >
              <span>Оформить заказ</span>
              <ArrowRight size={14} />
            </Link>

            <Link
              href={ROUTES.CART}
              onClick={() => setIsOpen(false)}
              className="flex h-11 w-full items-center justify-center rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
            >
              <span className="[@media(max-height:580px)]:hidden">Перейти в полную корзину</span>
              <span className="hidden [@media(max-height:580px)]:inline">Вся корзина</span>
            </Link>
          </div>
        ) : null}
      </div>
    </div>
  );
};
