"use client";

import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { useStoreBranch } from "@/entities/delivery";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { cartApi, summaryFromCart, useCartStore, type CartResponse } from "@/entities/cart";
import {
  deliveryApi,
  type DeliveryCalculateResponse,
  type DeliveryOptionsResponse,
  type DeliveryTimeSlotsResponse,
  type PickupPointListResponse,
} from "@/entities/delivery";
import { profileApi, type AddressResponse } from "@/entities/profile";
import { userApi, type UserMeResponse } from "@/entities/user";
import { isApiErrorStatus } from "@/shared/api";
import { ensureAccessToken } from "@/shared/api/client";
import {
  AuthGuard,
  PageLoading,
  clearStoredAuth,
  Container,
  getLoginRedirectHref,
  getStoredAccessToken,
} from "@/shared/ui";
import { Footer } from "@/widgets/footer";
import { checkoutMethods } from "../deliveryQuote";
import { CheckoutView } from "./CheckoutView";

interface CheckoutPageState {
  addresses: AddressResponse[] | null;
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
  const [revision, setRevision] = useState(0);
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

  useLiveReload("addresses delivery", () => setRevision(n => n + 1));
  useEffect(() => {
    let isActive = true;
    setIsRepricing(true);

    const loadCheckout = async (): Promise<void> => {
      try {
        const accessToken = await ensureAccessToken();
        if (!accessToken || !isActive) return;
        const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());
        const [cart, addresses, options, pickupPoints, userMe] = await Promise.all([
          cartApi.get(accessToken, selectedStoreId, true),
          profileApi.getAllAddresses(accessToken),
          deliveryApi.getOptions(),
          deliveryApi.getAllPickupPoints(),
          userApi.getMe(accessToken).catch(() => null),
        ]);

        const deliveryOptions = checkoutMethods(options, pickupPoints.items.length > 0);
        const defaultAddress =
          addresses.find((address) => address.is_default) ?? addresses[0];
        const defaultPickupPoint =
          pickupPoints.items.find((point) => point.id === selectedStoreId) ?? pickupPoints.items[0];

        const deliveryCalculation = createDeliveryCalculationFallback(deliveryOptions);

        const initialMethod = deliveryOptions.delivery.enabled ? "delivery" : "pickup";
        const slotsEnabled = deliveryOptions[initialMethod].has_time_slots ?? deliveryOptions.delivery.has_time_slots ?? true;
        const timeSlots: DeliveryTimeSlotsResponse = deliveryOptions.available && slotsEnabled && cart.items.some((item) => item.is_available) ? await deliveryApi.getTimeSlots({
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
  }, [pathname, router, selectedStoreId, revision]);

  useEffect(() => useCartStore.subscribe((store, previous) => {
    if (store.cart !== previous.cart && !store.pendingAction) {
      setState(current => current.status === "ready" ? { ...current, cart: store.cart } : current);
    }
  }), []);

  useEffect(() => {
    let isActive = true;

    let refreshing = false;
    const refreshUser = async () => {
      const accessToken = getStoredAccessToken();
      if (refreshing || !accessToken || document.visibilityState !== "visible") return;
      refreshing = true;
      const store = useCartStore.getState();
      if (state.status === "ready" && !isRepricing && !store.isLoading && !store.pendingAction) {
        void store.fetchCart(true).then(() => {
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
    state.status === "loading" ? (
      <PageLoading />
    ) : state.status === "ready" && deliveryOptions && !deliveryOptions.delivery.enabled && !deliveryOptions.pickup.enabled ? (
      <CheckoutErrorView unavailable />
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
        onAddressesChange={items => setState(current => ({ ...current, addresses: items }))}
        cart={cart}
        deliveryCalculation={deliveryCalculation}
        deliveryOptions={deliveryOptions}
        pickupPoints={pickupPoints}
        summary={summaryFromCart(cart)}
        timeSlots={timeSlots}
        currentUser={user}
        onCartChange={(nextCart) => setState((current) => ({ ...current, cart: nextCart }))}
      />
    ) : (
      <CheckoutErrorView />
    );

  return (
    <AuthGuard fallback={<PageLoading />}>
      {content}
      {state.status !== "loading" && <Footer />}
    </AuthGuard>
  );
};

const CheckoutErrorView = ({ unavailable = false }) => {
  return (
    <main className="bg-bg-primary min-h-[70vh]">
      <Container className="py-10 md:py-14">
        <section className="border-border max-w-2xl rounded-2xl border bg-white p-6 shadow-xs md:p-9">
          <h1 className="text-text-primary text-2xl font-bold">
            {unavailable ? "Сейчас нет доступных способов получения" : "Не удалось открыть оформление заказа"}
          </h1>
          <p className="text-text-secondary mt-3 text-sm leading-relaxed">
            {unavailable
              ? "Товары остались в корзине. Попробуйте оформить заказ позже."
              : "Возникла ошибка при получении корзины или доступных способов доставки. Попробуйте обновить страницу."}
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
