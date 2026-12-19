"use client";

import { useStoreBranch } from "@/entities/delivery";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { ShoppingBag } from "lucide-react";
import { cartApi, summaryFromCart, useCartStore, type CartResponse } from "@/entities/cart";
import { ROUTES } from "@/shared/config";
import {
  deliveryApi,
  type DeliveryCalculateResponse,
  type DeliveryOptionsResponse,
  type DeliveryTimeSlotsResponse,
  type PickupPointListResponse,
} from "@/entities/delivery";
import { profileApi, type AddressListResponse } from "@/entities/profile";
import { userApi, type UserMeResponse } from "@/entities/user";
import { isApiErrorStatus } from "@/shared/api";
import { ensureAccessToken } from "@/shared/api/client";
import {
  AuthGuard,
  clearStoredAuth,
  Container,
  getLoginRedirectHref,
  getStoredAccessToken,
} from "@/shared/ui";
import { Footer } from "@/widgets/footer";
import { CheckoutView } from "./CheckoutView";

interface CheckoutPageState {
  addresses: AddressListResponse | null;
  cart: CartResponse | null;
  deliveryCalculation: DeliveryCalculateResponse | null;
  deliveryOptions: DeliveryOptionsResponse | null;
  pickupPoints: PickupPointListResponse | null;
  timeSlots: DeliveryTimeSlotsResponse | null;
  user: UserMeResponse | null;
  status: "loading" | "ready" | "error";
}

export const CheckoutPage = () => {
  const selectedStoreId = useStoreBranch((state) => state.selectedStore?.id);
  const [isRepricing, setIsRepricing] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const [state, setState] = useState<CheckoutPageState>({
    addresses: null,
    cart: null,
    deliveryCalculation: null,
    deliveryOptions: null,
    pickupPoints: null,
    timeSlots: null,
    user: null,
    status: "loading",
  });

  useEffect(() => {
    let isActive = true;
    setIsRepricing(true);

    const loadCheckout = async (): Promise<void> => {
      try {
        const accessToken = await ensureAccessToken();
        if (!accessToken || !isActive) return;
        const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());
        const [cart, addresses, deliveryOptions, pickupPoints, userMe] = await Promise.all([
          cartApi.get(accessToken, selectedStoreId),
          profileApi.getAddresses(accessToken),
          deliveryApi.getOptions(),
          deliveryApi.getAllPickupPoints(),
          userApi.getMe(accessToken).catch(() => null),
        ]);

        const defaultAddress =
          addresses.items.find((address) => address.is_default) ?? addresses.items[0];
        const defaultPickupPoint =
          pickupPoints.items.find((point) => point.id === selectedStoreId) ?? pickupPoints.items[0];

        const deliveryCalculation = createDeliveryCalculationFallback(deliveryOptions);

        const initialMethod = deliveryOptions.delivery.enabled ? "delivery" : "pickup";
        const slotsEnabled = deliveryOptions[initialMethod].has_time_slots ?? deliveryOptions.delivery.has_time_slots ?? true;
        const timeSlots: DeliveryTimeSlotsResponse = slotsEnabled && cart.items.some((item) => item.is_available) ? await deliveryApi.getTimeSlots({
          date: today,
          delivery_type: initialMethod,
          address_id: initialMethod === "delivery" ? defaultAddress?.id ?? null : null,
          pickup_point_id: initialMethod === "pickup" ? defaultPickupPoint?.id ?? null : null,
          city: initialMethod === "delivery" ? defaultAddress?.city ?? null : defaultPickupPoint?.city ?? null,
        }) : { date: today, delivery_type: initialMethod, items: [] };

        if (isActive) {
          useCartStore.getState().setCart(cart);
          setState({
            addresses,
            cart,
            deliveryCalculation,
            deliveryOptions,
            pickupPoints,
            timeSlots,
            user: userMe ?? null,
            status: "ready",
          });
        }
      } catch (error) {
        if (!isActive) {
          return;
        }

        if (isApiErrorStatus(error, 401)) {
          clearStoredAuth();
          router.replace(getLoginRedirectHref(pathname || "/checkout"));
          return;
        }

        setState((currentState) => ({ ...currentState, status: "error" }));
      } finally {
        if (isActive) setIsRepricing(false);
      }
    };

    void loadCheckout();

    return () => {
      isActive = false;
    };
  }, [pathname, router, selectedStoreId]);

  useEffect(() => {
    let isActive = true;

    let refreshing = false;
    const refreshUser = async () => {
      const accessToken = getStoredAccessToken();
      if (refreshing || !accessToken || document.visibilityState !== "visible") return;
      refreshing = true;
      const store = useCartStore.getState();
      if (state.status === "ready" && !isRepricing && !store.isLoading && !store.pendingAction) {
        void store.fetchCart().then(() => {
          if (!isActive) return;
          const cart = useCartStore.getState().cart;
          if (cart !== store.cart) setState((current) => ({ ...current, cart }));
        });
      }

      try {
        const user = await userApi.getMe(accessToken);
        if (isActive) setState((current) => ({ ...current, user }));
      } catch {
        // Сохраняем последнее полученное состояние при ошибке запроса.
      } finally {
        refreshing = false;
      }
    };

    window.addEventListener("focus", refreshUser);
    document.addEventListener("visibilitychange", refreshUser);
    return () => {
      isActive = false;
      window.removeEventListener("focus", refreshUser);
      document.removeEventListener("visibilitychange", refreshUser);
    };
  }, [isRepricing, selectedStoreId, state.status]);

  const {
    addresses,
    cart,
    deliveryCalculation,
    deliveryOptions,
    pickupPoints,
    timeSlots,
    user,
  } = state;

  const content =
    state.status === "ready" && cart && !cart.items.some((item) => item.is_available) ? (
      <EmptyCheckout soldOut={cart.items.length > 0} />
    ) : state.status === "ready" &&
    addresses &&
    cart &&
    deliveryCalculation &&
    deliveryOptions &&
    pickupPoints &&
    timeSlots ? (
      <CheckoutView
        isRepricing={isRepricing}
        addresses={addresses}
        cart={cart}
        deliveryCalculation={deliveryCalculation}
        deliveryOptions={deliveryOptions}
        pickupPoints={pickupPoints}
        summary={summaryFromCart(cart)}
        timeSlots={timeSlots}
        currentUser={user}
        onCartChange={(nextCart) => setState((current) => ({ ...current, cart: nextCart }))}
      />
    ) : state.status === "loading" ? (
      <CheckoutSkeleton />
    ) : (
      <CheckoutErrorView />
    );

  return (
    <AuthGuard>
      {content}
      <Footer />
    </AuthGuard>
  );
};

const EmptyCheckout = ({ soldOut }: { soldOut: boolean }) => (
  <main className="bg-bg-primary min-h-[65vh]">
    <Container className="py-10 md:py-16">
      <section className="border-border mx-auto max-w-lg rounded-2xl border bg-white p-6 text-center shadow-xs md:p-9">
        <ShoppingBag aria-hidden className="mx-auto mb-4 size-14 rounded-2xl bg-emerald-50 p-3 text-emerald-700" />
        <h1 className="text-text-primary text-2xl font-bold">{soldOut ? "Нет доступных товаров" : "Корзина пуста"}</h1>
        <p className="text-text-secondary mt-3 text-sm leading-relaxed">
          {soldOut
            ? "Товары закончились в выбранном магазине. Они останутся в корзине. Выберите другой магазин или добавьте товары из каталога."
            : "Добавьте товары из каталога для оформления заказа."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3 text-sm font-bold">
          <Link className="rounded-xl bg-emerald-700 px-5 py-3 text-white hover:bg-emerald-800" href={ROUTES.CATALOG}>
            Перейти в каталог
          </Link>
          {soldOut && (
            <Link className="rounded-xl border border-emerald-700 px-5 py-3 text-emerald-700" href={ROUTES.CART}>
              Вернуться в корзину
            </Link>
          )}
        </div>
      </section>
    </Container>
  </main>
);

const CheckoutSkeleton = () => {
  return (
    <main className="bg-bg-primary min-h-[75vh] py-8">
      <Container className="max-w-7xl">
        <div className="mb-6 h-4 w-48 animate-pulse rounded-md bg-slate-200" />
        <div className="mb-8 h-8 w-64 animate-pulse rounded-lg bg-slate-200" />

        <div className="grid gap-8 xl:grid-cols-[1fr_380px]">
          <div className="space-y-6">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs animate-pulse">
                <div className="mb-4 flex items-center gap-3">
                  <div className="size-8 rounded-full bg-slate-200" />
                  <div className="h-5 w-48 rounded bg-slate-200" />
                </div>
                <div className="space-y-3 pt-2">
                  <div className="h-11 w-full rounded-xl bg-slate-100" />
                  <div className="h-11 w-3/4 rounded-xl bg-slate-100" />
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs animate-pulse h-96">
            <div className="mb-4 h-6 w-32 rounded bg-slate-200" />
            <div className="space-y-4 pt-4">
              <div className="h-16 w-full rounded-xl bg-slate-100" />
              <div className="h-16 w-full rounded-xl bg-slate-100" />
              <div className="h-12 w-full rounded-xl bg-emerald-100" />
            </div>
          </div>
        </div>
      </Container>
    </main>
  );
};

const CheckoutErrorView = () => {
  return (
    <main className="bg-bg-primary min-h-[70vh]">
      <Container className="py-10 md:py-14">
        <section className="border-border max-w-2xl rounded-2xl border bg-white p-6 shadow-xs md:p-9">
          <h1 className="text-text-primary text-2xl font-bold">Не удалось открыть оформление заказа</h1>
          <p className="text-text-secondary mt-3 text-sm leading-relaxed">
            Возникла ошибка при получении корзины или доступных способов доставки. Попробуйте обновить страницу.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 transition"
          >
            Обновить страницу
          </button>
        </section>
      </Container>
    </main>
  );
};

const createDeliveryCalculationFallback = (
  deliveryOptions: DeliveryOptionsResponse,
): DeliveryCalculateResponse => {
  return {
    available: false,
    delivery_price: null,
    free_delivery_from: deliveryOptions.delivery.free_from_amount ?? null,
    message: "Стоимость получения заказа будет рассчитана после выбора адреса или пункта самовывоза.",
    min_order_amount: deliveryOptions.delivery.min_order_amount ?? null,
    zone: null,
  };
};
