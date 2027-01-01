"use client";

import { safeSessionStorage } from "@/shared/lib/safe-storage";
import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { FormEvent, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import {
  Calendar,
  Check,
  CreditCard,
  LockKeyhole,
  MapPin,
  PackageCheck,
  ShieldCheck,
  ShoppingBag,
  Truck,
  UserRound,
} from "lucide-react";
import { cartApi, useCartStore, type CartItemResponse, type CartResponse, type CartSummaryResponse } from "@/entities/cart";
import { useStoreBranch } from "@/entities/delivery";
import {
  deliveryApi,
  type DeliveryCalculateResponse,
  type DeliveryOptionsResponse,
  type DeliveryTimeSlotResponse,
  type DeliveryTimeSlotsResponse,
  type PickupPointListResponse,
} from "@/entities/delivery";
import { orderApi, type OrderCreateRequest, type OrderCreateResponse } from "@/entities/order";
import { paymentApi, type PaymentCreateResponse } from "@/entities/payment";
import { AddressBook, deliveryAddressKey, formatAddress, resolveSelection } from "@/widgets/profile-addresses";
import type { AddressResponse } from "@/entities/profile";
import { paymentMethodsText, useDynamicStoreInfo } from "@/entities/settings";
import { userApi, type UserMeResponse } from "@/entities/user";
import { ApiError, apiClient, extractErrorMessage } from "@/shared/api";
import { cn, ROUTES } from "@/shared/config";
import { toPriceFormat } from "@/shared/lib/format";
import {
  formatPhoneMask,
  handlePhoneInputChange,
  normalizePhoneNumber,
} from "@/shared/lib/format/phone";
import { Button, Container } from "@/shared/ui";
import { PhoneVerificationModal } from "@/widgets/profile/ui/PhoneVerificationModal";
import { checkoutStockIssues, type StockIssue, type StockReport } from "../stockIssues";
import { StockIssues } from "./StockIssues";
import { bookingDeadline, canBook, deliveryQuoteState, minimumFromError, type DeliveryQuote } from "../deliveryQuote";

interface CheckoutViewProps {
  isRepricing?: boolean;
  addresses: AddressResponse[];
  onAddressesChange: (items: AddressResponse[]) => void;
  cart: CartResponse;
  deliveryCalculation: DeliveryCalculateResponse;
  deliveryOptions: DeliveryOptionsResponse;
  pickupPoints: PickupPointListResponse;
  summary: CartSummaryResponse;
  timeSlots: DeliveryTimeSlotsResponse;
  currentUser?: UserMeResponse | null | undefined;
  onCartChange: (cart: CartResponse) => void;
}

interface ContactState {
  name: string;
  phone: string;
  email: string;
}

type DeliveryType = "delivery" | "pickup";
type PaymentMethod = "online" | "on_delivery";

export const CheckoutView = ({
  isRepricing = false,
  addresses: addressItems,
  onAddressesChange,
  cart,
  deliveryCalculation,
  deliveryOptions,
  pickupPoints,
  summary,
  timeSlots,
  currentUser,
  onCartChange,
}: CheckoutViewProps) => {
  const { settings, isMaintenance, statusText } = useDynamicStoreInfo();
  const onlinePaymentEnabled = settings?.online_payment_enabled ?? true;
  const payOnDeliveryEnabled = settings?.pay_on_delivery_enabled ?? true;
  const loyaltyEnabled = settings?.loyalty_program_enabled ?? false;
  const isPaymentAvailable = onlinePaymentEnabled || payOnDeliveryEnabled;
  const [addressMode, setAddressMode] = useState<"list" | "add" | null>(null);
  const { selectedStore } = useStoreBranch();
  const defaultPickupPoint =
    (selectedStore && pickupPoints.items.find((point) => point.id === selectedStore.id)) ??
    pickupPoints.items[0];

  const [slotsData, setSlotsData] = useState<DeliveryTimeSlotsResponse>(timeSlots);
  const [isLoadingSlots, setIsLoadingSlots] = useState<boolean>(false);
  const [slotsError, setSlotsError] = useState(false);
  const [slotsRetry, setSlotsRetry] = useState(0);
  const isInitialSlotsMount = useRef(true);

  const firstAvailableSlot = useMemo(() => {
    return slotsData.items.find((slot) => slot.available) ?? slotsData.items[0] ?? null;
  }, [slotsData.items]);

  // Автозаполнение известных данных пользователя
  const [contact, setContact] = useState<ContactState>({
    name: currentUser?.name || "",
    phone: currentUser?.phone ? formatPhoneMask(currentUser.phone) : "",
    email: currentUser?.email || "",
  });
  const verificationTriggerRef = useRef<HTMLElement | null>(null);
  const editedContact = useRef(new Set<keyof ContactState>());

  useEffect(() => {
    if (currentUser) {
      setContact((prev) => ({
        name: editedContact.current.has("name") ? prev.name : prev.name || currentUser.name || "",
        phone: editedContact.current.has("phone") ? prev.phone : prev.phone || (currentUser.phone ? formatPhoneMask(currentUser.phone) : ""),
        email: editedContact.current.has("email") ? prev.email : prev.email || currentUser.email || "",
      }));
    }
  }, [currentUser]);
  const [deliveryType, setDeliveryType] = useState<DeliveryType>(deliveryOptions.delivery.enabled ? "delivery" : "pickup");
  const [preferredPaymentMethod, setPaymentMethod] = useState<PaymentMethod>("online");
  const paymentMethod: PaymentMethod = preferredPaymentMethod === "online"
    ? onlinePaymentEnabled ? "online" : "on_delivery"
    : payOnDeliveryEnabled ? "on_delivery" : "online";
  const [chosenAddressId, setChosenAddressId] = useState(() => resolveSelection(addressItems, null));
  const selectedAddressId = resolveSelection(addressItems, chosenAddressId);
  const [quote, setQuote] = useState<DeliveryQuote | null>(null);
  const [deliveryRetry, setDeliveryRetry] = useState(0);
  useLiveReload("delivery", () => { setSlotsRetry(n => n + 1); setDeliveryRetry(n => n + 1); });

  const [selectedPickupPointId, setSelectedPickupPointId] = useState(
    defaultPickupPoint?.id ?? null,
  );
  const [selectedDate, setSelectedDate] = useState(timeSlots.date);
  const [selectedSlotId, setSelectedSlotId] = useState(firstAvailableSlot?.id ?? null);
  const [order, setOrder] = useState<OrderCreateResponse | null>(null);
  const confirmationRef = useRef<HTMLHeadingElement>(null);
  const [payment, setPayment] = useState<PaymentCreateResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<React.ReactNode>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [isPromoInvalid, setIsPromoInvalid] = useState(false);
  const invalidPromo = isPromoInvalid || cart.promo_code_invalid;
  const [isRemovingPromo, setIsRemovingPromo] = useState(false);
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [stockConflict, setStockConflict] = useState<{ cart: CartResponse; reports: StockReport[] } | null>(null);
  const [isChangingItem, setIsChangingItem] = useState(false);
  const checkingCart = useCartStore(state => state.isLoading);
  const reports = stockConflict?.cart === cart ? stockConflict.reports : [];
  const stockIssues = checkoutStockIssues(cart.items, reports);
  const stockBlocked = stockIssues.length > 0;
  const stockBusy = isChangingItem || checkingCart || isRepricing || isRemovingPromo || isPending;
  const hasAvailableItems = cart.items.some(item => item.is_available);
  const [isVerifyModalOpen, setIsVerifyModalOpen] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [loyaltyBalance, setLoyaltyBalance] = useState<number | null>(null);
  const [loyaltyRevision, setLoyaltyRevision] = useState(0);
  useLiveReload("loyalty", () => setLoyaltyRevision(n => n + 1));
  const [requestedPoints, setRequestedPoints] = useState(0);
  useEffect(() => {
    let active = true;
    if (currentUser?.id) {
      apiClient.get<{ balance: number }>("/api/profile/loyalty")
        .then((info) => { if (active) setLoyaltyBalance(info.balance); })
        .catch(() => { if (active) setLoyaltyBalance(null); });
    }
    return () => { active = false; };
  }, [currentUser?.id, loyaltyRevision]);
  const orderRequestRef = useRef<{ key: string; payload: string } | null>(null);
  const storageKey = currentUser?.id ? `grocery-pending-order:customer:${currentUser.id}` : null;
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null);
  useLayoutEffect(() => {
    orderRequestRef.current = null;
    setUnconfirmed(storageKey ? safeSessionStorage.getItem(storageKey) : null);
  }, [storageKey]);

  const forgetSubmission = () => {
    if (storageKey) safeSessionStorage.removeItem(storageKey);
    orderRequestRef.current = null;
    setUnconfirmed(null);
  };

  const checkSubmission = () => {
    if (!unconfirmed || isPending) return;
    startTransition(async () => {
      try {
        const saved = await orderApi.getSubmission(unconfirmed);
        forgetSubmission();
        if (saved) {
          setOrder(saved);
          void useCartStore.getState().fetchCart();
          router.replace(ROUTES.PROFILE_ORDER(saved.id));
        } else {
          setErrorMessage("Заказ не найден. Проверьте корзину и подтвердите заказ ещё раз.");
        }
      } catch {
        setErrorMessage("Связь с магазином не восстановилась. Попробуйте проверить заказ позже.");
      }
    });
  };

  const selectedAddress = addressItems.find(address => address.id === selectedAddressId);

  useEffect(() => {
    if (selectedStore && pickupPoints.items.some((point) => point.id === selectedStore.id)) {
      setSelectedPickupPointId(selectedStore.id);
    }
  }, [selectedStore, pickupPoints.items]);

  const selectedPickupPoint = useMemo(() => {
    return (
      pickupPoints.items.find((point) => point.id === selectedPickupPointId) ?? defaultPickupPoint
    );
  }, [defaultPickupPoint, pickupPoints.items, selectedPickupPointId]);

  const addressId = deliveryType === "delivery" ? selectedAddress?.id ?? null : null;
  const pickupId = deliveryType === "pickup" ? selectedPickupPoint?.id ?? null : null;
  const hasSelectedLocation = Boolean(addressId || pickupId);
  const addressKey = deliveryType === "delivery" ? deliveryAddressKey(selectedAddress) : null;
  const orderAmount = summary.final_price ?? summary.subtotal ?? "0";
  const itemsTotal = Number(orderAmount);
  const quoteKey = JSON.stringify({
    store: selectedStore?.id,
    method: deliveryType,
    address: addressKey,
    pickup: pickupId,
    amount: orderAmount,
  });
  const {
    canCalculate,
    pending: isCalculatingDelivery,
    calculation,
    error: deliveryError,
    outsideZone,
    minOrderAmount,
  } = deliveryQuoteState({
    key: quoteKey,
    attempt: deliveryRetry,
    result: quote,
    hasLocation: hasSelectedLocation && hasAvailableItems && !stockBlocked,
    itemsTotal,
    minimum: Number(deliveryOptions[deliveryType].min_order_amount ?? deliveryOptions.delivery.min_order_amount ?? 0),
    isRepricing,
  });

  const orderWindow = calculation?.order_window;
  const closed = orderWindow?.is_open === false;
  const opening = closed ? orderWindow.opens_at : null;
  const blocked = closed && !opening;
  const slotsEnabled = orderWindow?.requires_slot ?? deliveryOptions[deliveryType].has_time_slots ?? deliveryOptions.delivery.has_time_slots ?? true;
  const firstDay = opening?.slice(0, 10);
  const transition = opening ?? orderWindow?.closes_at;

  useEffect(() => {
    if (slotsEnabled && firstDay && selectedDate < firstDay) {
      setSelectedDate(firstDay);
      setSelectedSlotId(null);
    }
  }, [firstDay, selectedDate, slotsEnabled]);

  useEffect(() => {
    if (!transition) return;
    const delay = Date.parse(transition) - Date.now();
    if (delay <= 0) return;
    const timer = window.setTimeout(() => {
      setDeliveryRetry(n => n + 1);
      setSlotsRetry(n => n + 1);
    }, delay + 250);
    return () => window.clearTimeout(timer);
  }, [transition]);

  useEffect(() => {
    if (!canCalculate) {
      setQuote(null);
      return;
    }
    let active = true;
    setQuote(previous => previous?.key === quoteKey ? previous : null);
    const loadQuote = async () => {
      try {
        const response = await deliveryApi.calculate({
          delivery_type: deliveryType,
          order_amount: orderAmount,
          address_id: addressId,
          pickup_point_id: pickupId,
        });
        if (active) setQuote({ key: quoteKey, attempt: deliveryRetry, calculation: response });
      } catch (error) {
        if (active) {
          const minimum = error instanceof ApiError ? minimumFromError(error.data, itemsTotal) : undefined;
          if (minimum !== undefined) {
            setQuote({ key: quoteKey, attempt: deliveryRetry, minimum });
          } else {
            const message = extractErrorMessage(error, "Не удалось рассчитать стоимость получения заказа.");
            setQuote({ key: quoteKey, attempt: deliveryRetry, error: message });
          }
        }
      }
    };
    void loadQuote();
    return () => { active = false; };
  }, [quoteKey, deliveryType, canCalculate, addressId, pickupId, orderAmount, itemsTotal, deliveryRetry]);

  const selectedSlot = useMemo(() => {
    if (slotsData.date !== selectedDate || slotsData.delivery_type !== deliveryType) return null;
    return slotsData.items.find((slot) => slot.id === selectedSlotId) ?? null;
  }, [deliveryType, selectedDate, selectedSlotId, slotsData]);

  useEffect(() => {
    if (!slotsEnabled || !slotsData.items.length) return;
    const deadline = Math.min(...slotsData.items.map(bookingDeadline));
    if (!Number.isFinite(deadline)) return;
    const expire = () => {
      const now = Date.now();
      if (now < deadline) return;
      setSlotsData(current => ({
        ...current,
        items: current.items.filter(slot => bookingDeadline(slot) > now),
      }));
    };
    const timer = window.setTimeout(expire, Math.max(0, deadline - Date.now()) + 1);
    document.addEventListener("visibilitychange", expire);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [slotsData, slotsEnabled]);

  // Динамическая подгрузка слотов при смене типа доставки, даты или точки получения
  useEffect(() => {
    setSlotsError(false);
    if (!slotsEnabled || blocked || !hasAvailableItems) {
      isInitialSlotsMount.current = false;
      setIsLoadingSlots(false);
      return;
    }
    if (isInitialSlotsMount.current) {
      isInitialSlotsMount.current = false;
      if (deliveryType === timeSlots.delivery_type && selectedDate === timeSlots.date) {
        return;
      }
    }

    let isActive = true;
    setIsLoadingSlots(true);

    const loadSlots = async () => {
      try {
        const res = await deliveryApi.getTimeSlots({
          date: selectedDate,
          delivery_type: deliveryType,
          pickup_point_id: deliveryType === "pickup" ? (selectedPickupPointId ?? null) : null,
          address_id: deliveryType === "delivery" ? (selectedAddressId ?? null) : null,
          city:
            deliveryType === "delivery"
              ? (selectedAddress?.city ?? null)
              : (selectedPickupPoint?.city ?? null),
        });

        if (isActive && res) {
          setSlotsData(res);
          const firstAvail = res.items.find((s) => canBook(s));
          setSelectedSlotId((prevId) => {
            const isPrevValid = res.items.some((s) => s.id === prevId && canBook(s));
            return isPrevValid ? prevId : (firstAvail?.id ?? null);
          });
        }
      } catch {
        if (isActive) {
          setSlotsData({ date: selectedDate, delivery_type: deliveryType, items: [] });
          setSelectedSlotId(null);
          setSlotsError(true);
        }
      } finally {
        if (isActive) {
          setIsLoadingSlots(false);
        }
      }
    };

    void loadSlots();

    return () => {
      isActive = false;
    };
  }, [
    deliveryType,
    selectedDate,
    selectedPickupPointId,
    selectedAddressId,
    addressKey,
    selectedAddress?.city,
    selectedPickupPoint?.city,
    timeSlots.date,
    timeSlots.delivery_type,
    slotsEnabled,
    blocked,
    selectedStore?.id,
    hasAvailableItems,
    slotsRetry,
  ]);

  const isDeliveryUnavailable = deliveryType === "delivery" && outsideZone;
  const canSwitchToPickup = deliveryOptions.pickup.enabled && !!selectedPickupPoint;
  const unavailableHint = canSwitchToPickup
    ? "Выберите другой адрес или заберите заказ в магазине."
    : "Выберите другой адрес доставки.";

  const itemsCount = cart.items.filter((item) => item.is_available).length;
  const maxPoints = Math.min(loyaltyBalance ?? 0, Math.max(0, Math.floor(itemsTotal) - 1));
  const pointsToSpend = loyaltyEnabled ? Math.min(requestedPoints, maxPoints) : 0;
  const deliveryPrice = calculation?.available ? calculation.delivery_price ?? null : null;
  const isMinOrderMet = itemsCount > 0 && itemsTotal >= minOrderAmount;
  const isUpdatingTotal = isRepricing || isRemovingPromo ||
    (isMinOrderMet && !deliveryError && (isCalculatingDelivery || (slotsEnabled && isLoadingSlots)));

  const [isSubmitted, setIsSubmitted] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<keyof ContactState, boolean>>>({});
  const touch = (key: keyof ContactState) => setTouched(prev => ({ ...prev, [key]: true }));
  const contactErrors = {
    name: contact.name.trim().length < 2,
    phone: !/^\+7\d{10}$/.test(normalizePhoneNumber(contact.phone)),
    email: Boolean(contact.email.trim()) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim()),
  };
  const locationError = !hasSelectedLocation;
  const timeError = slotsEnabled && (!selectedDate || !selectedSlot?.available || isLoadingSlots);

  const handleContactChange = (field: keyof ContactState, value: string): void => {
    editedContact.current.add(field);
    let nextValue = value;
    if (field === "phone") {
      nextValue = handlePhoneInputChange(value, contact.phone);
    }
    setContact((current) => ({
      ...current,
      [field]: nextValue,
    }));
  };

  const handleCreateOrder = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (invalidPromo || stockBlocked || stockBusy || order || unconfirmed || !cart.items.length) return;
    setNoticeMessage(null);
    if (isMaintenance || !isPaymentAvailable) {
      setErrorMessage(isMaintenance
        ? "Оформление заказов временно недоступно: технические работы"
        : "Нет доступных способов оплаты. Попробуйте оформить заказ позже.");
      return;
    }
    if (locationError) {
      setIsSubmitted(true);
      setErrorMessage(deliveryType === "delivery"
        ? "Добавьте или выберите адрес доставки."
        : "Выберите пункт самовывоза.");
      document.getElementById("checkout-step-3")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (!isMinOrderMet || blocked) return;
    if (isDeliveryUnavailable) {
      setErrorMessage(unavailableHint);
      return;
    }
    if (!calculation?.available || deliveryPrice === null) {
      setErrorMessage(deliveryError || "Дождитесь расчёта стоимости получения заказа.");
      return;
    }
    verificationTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setIsSubmitted(true);
    if (Object.values(contactErrors).some(Boolean) || locationError || timeError) {
      setErrorMessage("Заполните обязательные поля, выделенные красным.");
      const invalidSection = Object.values(contactErrors).some(Boolean) ? 1 : locationError ? 3 : 4;
      document.getElementById(`checkout-step-${invalidSection}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (isRepricing) {
      setErrorMessage("Дождитесь пересчёта корзины для выбранного магазина");
      return;
    }
    setErrorMessage(null);

    if (marketingConsent && !currentUser?.marketing_consent) {
      userApi.updateMarketingConsent(true).catch(() => {});
    }

    const resolvedSlotId = slotsEnabled && selectedSlot && canBook(selectedSlot) ? selectedSlot.id : null;

    if (slotsEnabled && !resolvedSlotId) {
      setErrorMessage("Выберите доступный интервал времени.");
      return;
    }

    const request: OrderCreateRequest = {
      expected_items: cart.items.map(({ product_id, quantity }) => ({ product_id, quantity })),
      expected_cart_total: String(summary.final_price),
      expected_delivery_price: String(deliveryPrice),
      delivery_type: deliveryType,
      payment_method: paymentMethod,
      customer_name: contact.name,
      customer_phone: normalizePhoneNumber(contact.phone),
      customer_email: contact.email || null,
      delivery_date: slotsEnabled ? selectedDate : null,
      delivery_time_slot_id: resolvedSlotId,
      ...(!slotsEnabled && opening ? { preorder_at: opening } : {}),
      comment: null,
      use_points: pointsToSpend,
      apartment: selectedAddress?.apartment ?? null,
      entrance: selectedAddress?.entrance ?? null,
      floor: selectedAddress?.floor ?? null,
      intercom: selectedAddress?.intercom ?? null,
    };

    if (deliveryType === "delivery") {
      if (!selectedAddress?.id) {
        setErrorMessage("Пожалуйста, выберите или добавьте адрес доставки.");
        return;
      }
      request.address_id = selectedAddress.id;
      request.pickup_point_id = selectedStore?.id ?? null;
    } else {
      if (!selectedPickupPoint?.id) {
        setErrorMessage("Пожалуйста, выберите пункт выдачи заказа.");
        return;
      }
      request.address_id = null;
      request.pickup_point_id = selectedPickupPoint.id;
    }

    startTransition(async () => {
      try {
        const payload = JSON.stringify({
          request,
          items: cart.items.map((item) => ({
            id: item.product_id,
            quantity: item.quantity,
            price: item.price,
          })),
        });
        const stored = orderRequestRef.current;
        const pendingRequest = stored?.payload === payload ? stored : {
          key: window.crypto?.randomUUID?.() ?? `ord_${Date.now()}_${Math.random().toString(36).slice(2)}`,
          payload,
        };
        orderRequestRef.current = pendingRequest;
        // Сохраняем только ключ. После перезагрузки можно узнать результат без повторного POST.
        if (storageKey) safeSessionStorage.setItem(storageKey, pendingRequest.key);
        let createdOrder: OrderCreateResponse;
        try {
          createdOrder = await orderApi.create(request, pendingRequest.key);
          if (!Number.isSafeInteger(createdOrder?.id)) throw new Error("Нет номера заказа");
        } catch (failure) {
          if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500 && failure.status !== 408) {
            // Ответ однозначный. Оставляем ключ в памяти для повтора той же корзины.
            if (storageKey) safeSessionStorage.removeItem(storageKey);
            throw failure;
          }
          const saved = await orderApi.getSubmission(pendingRequest.key).catch(() => undefined);
          if (saved === undefined) {
            setUnconfirmed(pendingRequest.key);
            return;
          }
          if (!saved) {
            if (storageKey) safeSessionStorage.removeItem(storageKey);
            setErrorMessage("Заказ не найден. Проверьте корзину и подтвердите заказ ещё раз.");
            return;
          }
          createdOrder = saved;
        }
        forgetSubmission();
        setOrder(createdOrder);
        void useCartStore.getState().fetchCart();

        let createdPaymentId: number | null = null;
        if (
          createdOrder.payment_method === "online" &&
          ["pending_payment", "new"].includes(createdOrder.status) &&
          ["unpaid", "pending"].includes(createdOrder.payment_status)
        ) {
          try {
            const createdPayment = await paymentApi.create({ order_id: createdOrder.id });
            setPayment(createdPayment);
            createdPaymentId = createdPayment.id;
          } catch {
            // Оплата может быть продолжена со страницы успеха
          }
        }

        const successParams = new URLSearchParams();
        successParams.set("order_id", String(createdOrder.id));
        if (createdPaymentId) {
          successParams.set("payment_id", String(createdPaymentId));
        }
        router.push(`${ROUTES.CHECKOUT_SUCCESS}?${successParams.toString()}`);
      } catch (err: any) {
        const minimum = err instanceof ApiError ? minimumFromError(err.data, itemsTotal) : undefined;
        if (minimum !== undefined) {
          setQuote({ key: quoteKey, attempt: deliveryRetry, minimum });
        } else if (err instanceof ApiError && err.status === 403 && err.data?.code === "PHONE_VERIFICATION_REQUIRED") {
          setIsVerifyModalOpen(true);
          setErrorMessage("Необходимо подтвердить номер телефона перед созданием заказа.");
        } else if (err instanceof ApiError && err.status === 409 && err.data?.code === "STORE_HOURS_CHANGED") {
          setErrorMessage("График магазина изменился. Проверьте время получения и подтвердите заказ ещё раз.");
          setDeliveryRetry(n => n + 1);
          setSlotsRetry(n => n + 1);
        } else if (err instanceof ApiError && err.status === 409 && err.data?.code === "CART_ITEMS_CHANGED") {
          const storeId = selectedStore?.id;
          if (storeId !== useStoreBranch.getState().selectedStore?.id) return;
          await useCartStore.getState().fetchCart(true);
          if (storeId !== useStoreBranch.getState().selectedStore?.id) return;
          const next = useCartStore.getState().cart;
          if (next !== cart) onCartChange(next);
          setErrorMessage(<ChangedItems before={cart.items} after={next.items} />);
        } else if (err instanceof ApiError && err.status === 409 && err.data?.code === "DELIVERY_PRICE_CHANGED") {
          setDeliveryRetry(value => value + 1);
          setErrorMessage("Стоимость получения изменилась. Проверьте новый итог и подтвердите заказ ещё раз.");
        } else if (err instanceof ApiError && err.status === 409 && err.data?.code === "LOYALTY_BALANCE_CHANGED") {
          const available = Number(err.data.available_points);
          const balance = Number.isSafeInteger(available) && available >= 0 ? available : 0;
          setLoyaltyBalance(balance);
          setRequestedPoints(balance);
          setErrorMessage("Баланс бонусов изменился. Проверьте новую сумму и подтвердите заказ ещё раз.");
        } else if (err instanceof ApiError && err.status === 409 && (err.data?.code === "PROMO_CODE_INVALID" || err.data?.detail === "Промокод больше недействителен")) {
          setIsPromoInvalid(true);
          setErrorMessage("Промокод больше недействителен. Удалите его, проверьте итоговую сумму и подтвердите заказ снова.");
        } else if (err instanceof ApiError && err.status === 409 && Array.isArray(err.data?.items) && err.data.items.length) {
          if (selectedStore?.id !== useStoreBranch.getState().selectedStore?.id) return;
          const current = useCartStore.getState().cart;
          const reports: StockReport[] = err.data.items;
          if (checkoutStockIssues(current.items, reports).length) {
            setStockConflict({ cart: current, reports });
          } else {
            setErrorMessage("Корзина изменилась. Проверьте товары перед оформлением.");
          }
        } else {
          setErrorMessage(
            extractErrorMessage(
              err,
              "Не удалось создать заказ. Проверьте данные и попробуйте еще раз.",
            ),
          );
        }
      }
    });
  };

  useEffect(() => {
    if (stockConflict?.cart !== cart) return;
    const panel = document.getElementById("checkout-stock");
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView({ block: "nearest" });
  }, [cart, stockConflict]);

  const handleStockChange = async (itemId: number, quantity: number | null) => {
    if (stockBusy || order) return;
    const storeId = selectedStore?.id;
    const currentStore = () => storeId === useStoreBranch.getState().selectedStore?.id;
    setIsChangingItem(true);
    setErrorMessage(null);
    setNoticeMessage(null);
    try {
      const response = quantity === null
        ? await cartApi.deleteItem(itemId)
        : await cartApi.updateItem(itemId, { quantity });
      if (!currentStore()) return;
      const next = response.cart;
      useCartStore.getState().setCart(next);
      onCartChange(next);
      const changed = cart.items.find(item => item.id === itemId);
      const remaining = reports.filter(row => row.product_id !== changed?.product_id);
      setStockConflict(remaining.length ? { cart: next, reports: remaining } : null);
      if (next.items.length && !checkoutStockIssues(next.items, remaining).length) {
        setNoticeMessage("Корзина обновлена. Проверьте итоговую сумму перед оформлением.");
      }
    } catch (error) {
      if (!currentStore()) return;
      if (error instanceof ApiError && [404, 409].includes(error.status)) {
        const previous = useCartStore.getState().cart;
        await useCartStore.getState().fetchCart(true);
        if (!currentStore()) return;
        const updated = useCartStore.getState().cart;
        if (updated !== previous) onCartChange(updated);
      }
      setErrorMessage(extractErrorMessage(error, "Не удалось обновить корзину. Попробуйте ещё раз."));
    } finally {
      setIsChangingItem(false);
    }
  };

  const handleRemoveInvalidPromo = async (): Promise<void> => {
    if (stockBusy || stockBlocked) return;
    const storeId = selectedStore?.id;
    setIsRemovingPromo(true);
    try {
      const response = await cartApi.removePromoCode();
      if (storeId !== useStoreBranch.getState().selectedStore?.id) return;
      onCartChange(response.cart);
      useCartStore.getState().setCart(response.cart);
      setIsPromoInvalid(false);
      setErrorMessage(null);
      setNoticeMessage("Промокод удалён. Проверьте итоговую сумму и подтвердите заказ снова.");
    } catch (error: unknown) {
      if (storeId === useStoreBranch.getState().selectedStore?.id) {
        setErrorMessage(extractErrorMessage(error, "Не удалось обновить корзину. Попробуйте ещё раз."));
      }
    } finally {
      setIsRemovingPromo(false);
    }
  };

  useEffect(() => {
    setStockConflict(null);
    setIsPromoInvalid(false);
    setErrorMessage(null);
    setNoticeMessage(null);
  }, [selectedStore?.id]);

  useEffect(() => {
    if (!order && !unconfirmed) return;
    window.scrollTo({ top: 0, behavior: "instant" });
    confirmationRef.current?.focus({ preventScroll: true });
  }, [order, unconfirmed]);

  if (unconfirmed && !order) {
    return (
      <main className="bg-bg-primary min-h-[65vh]">
        <Container className="py-10 md:py-16">
          <section className="border-border mx-auto max-w-lg rounded-2xl border bg-bg-primary p-6 text-center shadow-xs md:p-9">
            <ShoppingBag aria-hidden className="mx-auto mb-4 size-14 rounded-2xl bg-accent-light p-3 text-accent-hover" />
            <h1 ref={confirmationRef} tabIndex={-1} className="text-text-primary text-2xl font-bold outline-none">
              Проверить оформление заказа
            </h1>
            <p className="text-text-secondary mt-3">Ответ магазина не пришёл. Заказ мог сохраниться. Сначала проверьте его, чтобы избежать повторной покупки.</p>
            {errorMessage && <p role="alert" className="mt-3 text-sm text-error">{errorMessage}</p>}
            <div className="mt-6 flex flex-wrap justify-center gap-3 text-sm font-bold">
              <button type="button" disabled={isPending} onClick={checkSubmission}
                className="rounded-xl bg-accent-primary px-5 py-3 text-accent-contrast disabled:opacity-60">
                {isPending ? "Проверяем…" : "Проверить заказ"}
              </button>
              <Link className="rounded-xl bg-accent-light px-5 py-3 text-accent-hover" href={ROUTES.PROFILE_ORDERS}>Мои заказы</Link>
            </div>
          </section>
        </Container>
      </main>
    );
  }

  if (order || (!cart.items.length && isPending)) {
    return (
      <main className="bg-bg-primary min-h-[65vh]">
        <Container className="py-10 md:py-16">
          <section role="status" className="border-border mx-auto max-w-lg rounded-2xl border bg-white p-6 text-center shadow-xs md:p-9">
            {order ? (
              <>
                <PackageCheck aria-hidden className="mx-auto mb-4 size-14 rounded-2xl bg-emerald-50 p-3 text-emerald-700" />
                <h1 ref={confirmationRef} tabIndex={-1} className="text-text-primary text-2xl font-bold outline-none">
                  Заказ №{order.order_number} оформлен
                </h1>
                <p className="text-text-secondary mt-3">Сумма заказа {toPriceFormat(order.final_price)}</p>
                <div className="mt-6 flex flex-wrap justify-center gap-3 text-sm font-bold">
                  {payment?.payment_url ? (
                    <a className="rounded-xl bg-emerald-700 px-5 py-3 text-white hover:bg-emerald-800" href={payment.payment_url}>
                      Перейти к оплате
                    </a>
                  ) : null}
                  <Link className="rounded-xl bg-emerald-50 px-5 py-3 text-emerald-800 hover:bg-emerald-100" href={ROUTES.PROFILE_ORDER(order.id)}>
                    Открыть заказ
                  </Link>
                </div>
              </>
            ) : (
              <>
                <Loader2 aria-hidden className="mx-auto mb-4 size-8 animate-spin text-emerald-700" />
                <h1 className="text-text-primary text-2xl font-bold">Оформляем заказ…</h1>
              </>
            )}
          </section>
        </Container>
      </main>
    );
  }

  if (!cart.items.length) return <EmptyCheckout />;

  return (
    <main className="bg-bg-primary min-h-[70vh]">
      <Container className="py-6 md:py-8">
        <nav className="text-text-secondary mb-6 flex flex-wrap items-center gap-2 text-sm">
          <Link className="hover:text-accent-primary" href={ROUTES.HOME} prefetch={false}>
            Главная
          </Link>
          <span>/</span>
          <Link className="hover:text-accent-primary" href={ROUTES.CART}>
            Корзина
          </Link>
          <span>/</span>
          <span>Оформление заказа</span>
        </nav>

        <h1 className="text-text-primary mb-7 text-4xl font-bold md:text-5xl">Оформление заказа</h1>

        {stockBlocked && (
          <a href="#checkout-stock" className="mb-4 inline-flex items-center gap-2 text-sm font-bold text-amber-900 underline underline-offset-4 xl:hidden">
            <AlertCircle aria-hidden size={16} /> Проверьте наличие товаров в заказе
          </a>
        )}

        {isMaintenance ? (
          <div className="mb-6 flex items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm font-semibold text-amber-900">
            <AlertCircle className="shrink-0 text-amber-600" size={20} />
            <span>
              {statusText || "Магазин закрыт на техническое обслуживание"}. Оформление заказов
              временно приостановлено.
            </span>
          </div>
        ) : null}

        <form
          className="mt-5 grid gap-5 sm:mt-8 sm:gap-8 xl:grid-cols-[minmax(0,1fr)_390px]"
          noValidate
          onSubmit={handleCreateOrder}
        >
          <div className="min-w-0 space-y-4">
            <CheckoutSection icon={<UserRound size={24} />} number={1} title="Контактные данные">
              <div className="grid gap-4 md:grid-cols-3">
                <Field
                  label="Имя"
                  maxLength={100}
                  error={(isSubmitted || !!touched.name) && contactErrors.name}
                  onBlur={() => touch("name")}
                  value={contact.name}
                  onChange={(value) => handleContactChange("name", value)}
                />
                <Field
                  label="Телефон"
                  error={(isSubmitted || !!touched.phone) && contactErrors.phone}
                  value={contact.phone}
                  onChange={(value) => handleContactChange("phone", value)}
                  type="tel"
                  placeholder="+7 (___) ___-__-__"
                  maxLength={18}
                  onBlur={() => {
                    touch("phone");
                    if (contact.phone === "+7 (" || contact.phone === "+7") {
                      handleContactChange("phone", "");
                    }
                  }}
                />
                <Field
                  label="Почта (необязательно)"
                  required={false}
                  error={(isSubmitted || !!touched.email) && contactErrors.email}
                  onBlur={() => touch("email")}
                  type="email"
                  value={contact.email}
                  onChange={(value) => handleContactChange("email", value)}
                />
              </div>
            </CheckoutSection>

            <CheckoutSection icon={<Truck size={24} />} number={2} title="Доставка или самовывоз">
              <div className="grid gap-4 md:grid-cols-2">
                <ChoiceCard
                  checked={deliveryType === "delivery"}
                  disabled={!deliveryOptions.delivery.enabled}
                  title={deliveryOptions.delivery.title || "Доставка"}
                  text={deliveryOptions.delivery.description ?? "Привезем по указанному адресу"}
                  onClick={() => setDeliveryType("delivery")}
                />
                <ChoiceCard
                  checked={deliveryType === "pickup"}
                  disabled={!deliveryOptions.pickup.enabled}
                  title={deliveryOptions.pickup.title || "Самовывоз"}
                  text={deliveryOptions.pickup.description ?? "Заберите из ближайшего магазина"}
                  onClick={() => setDeliveryType("pickup")}
                />
              </div>
            </CheckoutSection>

            <CheckoutSection
              icon={<MapPin size={24} />}
              number={3}
              title={deliveryType === "delivery" ? "Адрес доставки" : "Точка самовывоза"}
              error={isSubmitted && locationError}
            >
              {locationError && (
                <p role="status" className="mb-3 text-sm text-slate-600">
                  {deliveryType === "delivery"
                    ? "Добавьте или выберите адрес доставки."
                    : "Выберите пункт самовывоза."}
                </p>
              )}
              {deliveryType === "delivery" ? (
                <>
                  <AddressSelector
                    addresses={addressItems}
                    selectedAddressId={selectedAddressId}
                    onSelect={setChosenAddressId}
                    onManage={() => setAddressMode("list")}
                  />
                  <button type="button" className="mt-3 text-sm font-bold text-emerald-700 hover:underline"
                    onClick={() => setAddressMode("add")}>
                    + Добавить адрес
                  </button>
                  {isDeliveryUnavailable ? (
                    <div className="mt-4 rounded-xl border border-rose-200/80 bg-rose-50 p-3.5 text-xs font-medium text-rose-800">
                      <div className="mb-0.5 flex items-center gap-1.5 font-bold text-rose-900">
                        <AlertCircle size={15} className="shrink-0 text-rose-600" />
                        <span>Адрес за пределами зоны курьерской доставки</span>
                      </div>
                      <p className="leading-relaxed">{unavailableHint}</p>
                      {canSwitchToPickup && (
                        <button
                          type="button"
                          onClick={() => setDeliveryType("pickup")}
                          className="mt-2.5 min-h-11 cursor-pointer rounded-xl bg-accent-primary px-4 py-2 text-sm font-bold text-white transition hover:bg-accent-hover"
                        >
                          Перейти на самовывоз
                        </button>
                      )}
                    </div>
                  ) : null}
                </>
              ) : (
                selectedPickupPoint ? (
                  <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-4">
                    <p className="text-sm font-bold text-slate-900">{selectedPickupPoint.name}</p>
                    <p className="mt-1 text-xs text-slate-600">
                      {selectedPickupPoint.city}, {selectedPickupPoint.address}
                    </p>
                    <p className="mt-2 text-[11px] font-semibold text-emerald-700">
                      Пункт выдачи выбран в шапке сайта
                    </p>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">
                    Выберите пункт выдачи в шапке сайта.
                  </p>
                )
              )}
            </CheckoutSection>

            <CheckoutSection
              icon={<Calendar size={24} />}
              number={4}
              title="Дата и время получения"
              error={!isDeliveryUnavailable && isSubmitted && timeError}
            >
              {closed && (
                <div role="status" className="mb-3 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-950">
                  <p className="font-semibold">{orderWindow.message}</p>
                  <p className="mt-1">{blocked ? "Товары останутся в корзине." : slotsEnabled
                    ? "Для предзаказа выберите время получения после открытия."
                    : "Можно оформить предзаказ. Начнём обработку после открытия."}</p>
                </div>
              )}
              {!blocked && !isDeliveryUnavailable && slotsEnabled && !isLoadingSlots && !slotsError && selectedSlotId !== null && !selectedSlot && (
                <p role="status" className="mb-2 text-sm text-amber-800">Время записи истекло. Выберите другой интервал.</p>
              )}
              {isDeliveryUnavailable ? (
                <p className="text-sm text-text-secondary">Выбор времени появится, когда доставка будет доступна.</p>
              ) : blocked ? null : slotsEnabled ? <DateAndSlotPicker
                key={firstDay}
                minimumDate={firstDay}
                selectedDate={selectedDate}
                selectedSlotId={selectedSlotId}
                slots={slotsData.items}
                isLoading={isLoadingSlots}
                hasError={slotsError}
                onRetry={() => setSlotsRetry((value) => value + 1)}
                onDateChange={setSelectedDate}
                onSlotChange={setSelectedSlotId}
              /> : closed ? null : <p className="text-sm text-slate-600">Оформление без выбора даты и времени получения.</p>}
            </CheckoutSection>

            <CheckoutSection icon={<CreditCard size={24} />} number={5} title="Способ оплаты">
              <div className="grid gap-3 sm:grid-cols-2">
                <ChoiceCard
                  checked={isPaymentAvailable && paymentMethod === "online"}
                  disabled={!onlinePaymentEnabled}
                  title="Онлайн"
                  text={onlinePaymentEnabled ? "Карта или СБП на странице оплаты" : "Временно недоступно"}
                  onClick={() => setPaymentMethod("online")}
                />
                <ChoiceCard
                  checked={isPaymentAvailable && paymentMethod === "on_delivery"}
                  disabled={!payOnDeliveryEnabled}
                  title="При получении"
                  text={!payOnDeliveryEnabled ? "Временно недоступно" : deliveryType === "pickup" ? "В пункте самовывоза" : "Курьеру при доставке"}
                  onClick={() => setPaymentMethod("on_delivery")}
                />
              </div>
              {!isPaymentAvailable ? (
                <p role="alert" className="mt-3 text-sm text-rose-700">Нет доступных способов оплаты. Попробуйте оформить заказ позже.</p>
              ) : null}
            </CheckoutSection>

          </div>

          <aside className="space-y-5 xl:sticky xl:top-5 xl:self-start">
            {stockBlocked && (
              <StockIssues issues={stockIssues} busy={stockBusy} onChange={handleStockChange} />
            )}
            {deliveryError && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
                <p>{deliveryError}</p>
                <Button type="button" className="relative mt-3" onClick={() => setDeliveryRetry(value => value + 1)}
                  disabled={isCalculatingDelivery} aria-busy={isCalculatingDelivery}>
                  <span className={isCalculatingDelivery ? "opacity-0" : undefined}>Повторить расчёт</span>
                  {isCalculatingDelivery && <Loader2 aria-hidden className="absolute animate-spin" size={18} />}
                </Button>
              </div>
            )}
            {!stockBlocked && loyaltyEnabled && loyaltyBalance !== null && (
              <label className="block rounded-2xl border border-slate-200 bg-white p-5 text-sm font-semibold">
                Списать бонусы · доступно {loyaltyBalance}
                <input className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3" name="use_points" type="number" min={0} max={maxPoints} step={1} value={pointsToSpend} onChange={(event) => setRequestedPoints(Math.max(0, Math.floor(Number(event.target.value) || 0)))} />
                <span className="mt-2 block text-xs font-normal text-slate-500">Можно списать до {maxPoints} бонусов. Минимум 1 ₽ за товары и доставка оплачиваются отдельно.</span>
              </label>
            )}
            <OrderSummary
              cart={cart}
              currentUser={currentUser}
              deliveryCalculation={calculation ?? deliveryCalculation}
              deliveryPrice={deliveryPrice}
              isDeliveryUnavailable={isDeliveryUnavailable}
              deliveryType={deliveryType}
              isPending={isPending}
              stockIssues={stockIssues}
              checkingCart={checkingCart || isChangingItem}
              incomplete={Object.values(contactErrors).some(Boolean) || locationError || timeError}
              errorMessage={errorMessage || (invalidPromo && !stockBlocked
                ? cart.promo_code_issue ?? "Промокод больше не действует. Итог пересчитан без него."
                : null)}
              noticeMessage={stockBlocked ? null : noticeMessage}
              onRemoveInvalidPromo={invalidPromo && !stockBlocked ? () => { void handleRemoveInvalidPromo(); } : undefined}
              isPaymentAvailable={isPaymentAvailable}
              isRepricing={isUpdatingTotal}
              summary={summary}
              itemsCount={itemsCount}
              itemsTotal={itemsTotal}
              minOrderAmount={minOrderAmount}
              onRetryMinimum={canCalculate && !isCalculatingDelivery && !deliveryError
                ? () => setDeliveryRetry(value => value + 1)
                : undefined}
              pointsToSpend={pointsToSpend}
              marketingConsent={marketingConsent}
              onMarketingConsentChange={setMarketingConsent}
            />
            <CheckoutBenefits
              paymentText={paymentMethodsText(onlinePaymentEnabled, payOnDeliveryEnabled)}
              itemsTotal={itemsTotal}
              freeFrom={deliveryType === "delivery" && calculation?.available && calculation.free_delivery_from != null ? Number(calculation.free_delivery_from) : null}
            />
          </aside>
        </form>
        {addressMode && (
          <AddressBook mode={addressMode} initialItems={addressItems}
            selectedId={selectedAddressId} onSelect={setChosenAddressId}
            onClose={() => setAddressMode(null)}
            onChange={(items, createdId) => {
              onAddressesChange(items);
              setChosenAddressId(previous => createdId ?? resolveSelection(items, previous));
            }} />
        )}
        <PhoneVerificationModal
          key={currentUser?.phone || contact.phone}
          returnFocusRef={verificationTriggerRef}
          isOpen={isVerifyModalOpen}
          phone={currentUser?.phone || contact.phone || ""}
          onClose={() => setIsVerifyModalOpen(false)}
          onSuccess={() => {
            setIsVerifyModalOpen(false);
            setErrorMessage(null);
          }}
        />
      </Container>
    </main>
  );
};

const EmptyCheckout = () => (
  <main className="bg-bg-primary min-h-[65vh]">
    <Container className="py-10 md:py-16">
      <section className="border-border mx-auto max-w-lg rounded-2xl border bg-white p-6 text-center shadow-xs md:p-9">
        <ShoppingBag aria-hidden className="mx-auto mb-4 size-14 rounded-2xl bg-emerald-50 p-3 text-emerald-700" />
        <h1 className="text-text-primary text-2xl font-bold">Корзина пуста</h1>
        <p className="text-text-secondary mt-3 text-sm leading-relaxed">
          Добавьте товары из каталога для оформления заказа.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3 text-sm font-bold">
          <Link className="rounded-xl bg-emerald-700 px-5 py-3 text-white hover:bg-emerald-800" href={ROUTES.CATALOG} target="_blank" rel="noopener">
            Перейти в каталог
          </Link>
        </div>
      </section>
    </Container>
  </main>
);

interface CheckoutSectionProps {
  children: React.ReactNode;
  icon: React.ReactNode;
  number: number;
  title: string;
  error?: boolean;
}

const CheckoutSection = ({ children, icon, number, title, error }: CheckoutSectionProps) => {
  return (
    <section
      id={"checkout-step-" + number}
      className={cn("bg-bg-primary scroll-mt-24 rounded-lg border p-5 shadow-[0_12px_34px_rgb(20_28_18/0.05)]", error ? "border-red-500 ring-1 ring-red-500" : "border-border")}
    >
      <h2 className="mb-5 flex items-center gap-3 text-xl font-bold">
        <span className="text-accent-primary">{icon}</span>
        {number}. {title}
      </h2>
      {children}
    </section>
  );
};

interface FieldProps {
  label: string;
  value: string;
  error?: boolean;
  type?: string;
  placeholder?: string;
  maxLength?: number;
  required?: boolean;
  onBlur?: () => void;
  onChange: (value: string) => void;
}

const Field = ({
  label,
  error: invalid,
  onChange,
  onBlur,
  placeholder,
  maxLength,
  required = true,
  type = "text",
  value,
}: FieldProps) => {
  const [editing, setEditing] = useState(false);
  const error = !editing && invalid;
  return (
    <label className="block">
      <span className="text-text-secondary mb-2 block text-sm">{label}</span>
      <input
        className={cn("h-12 w-full rounded-lg border px-4 text-sm transition outline-none", error ? "border-red-500 bg-red-50 focus:border-red-500" : "border-border focus:border-accent-primary")}
        aria-invalid={error || undefined}
        required={required}
        type={type}
        autoComplete={type === "tel" ? "tel" : undefined}
        placeholder={placeholder}
        maxLength={maxLength}
        onFocus={() => setEditing(true)}
        onBlur={() => { setEditing(false); onBlur?.(); }}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {error && <span className="mt-1 block text-xs text-red-600">{value.trim() ? "Проверьте правильность заполнения" : "Обязательное поле"}</span>}
    </label>
  );
};

interface ChoiceCardProps {
  checked: boolean;
  title: string;
  text: string;
  disabled?: boolean;
  onClick: () => void;
}

const ChoiceCard = ({ checked, disabled = false, onClick, text, title }: ChoiceCardProps) => {
  return (
    <button
      className={cn(
        "grid min-h-18 grid-cols-[24px_minmax(0,1fr)] items-center gap-4 rounded-lg border p-4 text-left transition",
        checked
          ? "border-accent-primary bg-bg-hover"
          : "border-border bg-bg-primary hover:bg-bg-secondary",
        disabled && "cursor-not-allowed opacity-50",
      )}
      type="button"
      disabled={disabled}
      aria-pressed={checked}
      onClick={onClick}
    >
      <span
        className={cn(
          "grid size-5 place-items-center rounded-full border",
          checked ? "border-accent-primary bg-accent-primary" : "border-text-muted",
        )}
      >
        {checked ? <Check className="text-accent-contrast" size={13} /> : null}
      </span>
      <span>
        <span className="block font-bold">{title}</span>
        <span className="text-text-secondary mt-1 block text-sm">{text}</span>
      </span>
    </button>
  );
};

interface AddressSelectorProps {
  addresses: AddressResponse[];
  selectedAddressId: number | null;
  onSelect: (addressId: number) => void;
  onManage: () => void;
}

const AddressSelector = ({ addresses, onSelect, onManage, selectedAddressId }: AddressSelectorProps) => {
  const selectedAddress = addresses.find((address) => address.id === selectedAddressId);

  return (
    <div className="grid items-center gap-3 md:grid-cols-[minmax(0,1fr)_180px]">
      {addresses.length > 1 ? (
        <label className="block min-w-0">
          <span className="mb-2 block text-xs font-semibold text-slate-600">
            Выберите адрес доставки
          </span>
          <select
            className="h-12 w-full min-w-0 rounded-lg border border-emerald-600 bg-emerald-50 px-3 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-emerald-500/20"
            value={selectedAddress?.id ?? ""}
            onChange={(event) => onSelect(Number(event.target.value))}
          >
            {!selectedAddress && <option value="" disabled>Выберите адрес</option>}
            {addresses.map((address) => (
              <option key={address.id} value={address.id}>
                {address.title && address.title + " · "}{formatAddress(address)}
              </option>
            ))}
          </select>
        </label>
      ) : addresses[0] ? (
        <div className="flex min-h-18 items-center gap-4 rounded-lg border border-emerald-600 bg-emerald-50 p-4">
          <Check size={20} className="shrink-0 text-emerald-600" />
          <div className="min-w-0">
            {addresses[0].title && <p className="font-bold text-slate-800 [overflow-wrap:anywhere]">{addresses[0].title}</p>}
            <p className="text-sm font-semibold text-slate-800 [overflow-wrap:anywhere]">{formatAddress(addresses[0])}</p>
          </div>
        </div>
      ) : (
        <p className="text-sm text-slate-500">
          У вас пока нет сохранённых адресов.
        </p>
      )}
      {addresses.length > 0 && (
        <button type="button" onClick={onManage} aria-haspopup="dialog"
          className="min-h-11 cursor-pointer rounded-xl border border-emerald-200 text-sm font-semibold text-emerald-700 hover:bg-emerald-50">
          Управление адресами
        </button>
      )}
    </div>
  );
};

interface DateAndSlotPickerProps {
  minimumDate: string | undefined;
  selectedDate: string;
  selectedSlotId: number | null;
  slots: DeliveryTimeSlotResponse[];
  isLoading?: boolean;
  hasError: boolean;
  onRetry: () => void;
  onDateChange: (date: string) => void;
  onSlotChange: (slotId: number) => void;
}

const DateAndSlotPicker = ({
  minimumDate,
  onDateChange,
  onSlotChange,
  hasError,
  onRetry,
  selectedDate,
  selectedSlotId,
  slots,
  isLoading = false,
}: DateAndSlotPickerProps) => {
  const todayStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());
  const earliest = minimumDate && minimumDate > todayStr ? minimumDate : todayStr;
  const isToday = selectedDate === todayStr;
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const date = parseDateValue(selectedDate < earliest ? earliest : selectedDate);
    return new Date(date.getFullYear(), date.getMonth(), 1);
  });
  const monthLabel = new Intl.DateTimeFormat("ru-RU", {
    month: "long",
    year: "numeric",
  }).format(visibleMonth);
  const monthStartOffset = (visibleMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(
    visibleMonth.getFullYear(),
    visibleMonth.getMonth() + 1,
    0,
  ).getDate();
  const calendarDays: Array<number | null> = [
    ...Array.from({ length: monthStartOffset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  const today = parseDateValue(earliest);
  const isPreviousMonthDisabled =
    visibleMonth.getFullYear() === today.getFullYear() && visibleMonth.getMonth() <= today.getMonth();

  const [hours, minutes] = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date()).split(":").map(Number);
  const currentMinutes = (hours ?? 0) * 60 + (minutes ?? 0) + 45;

  const processedSlots = slots.map((slot) => {
    let available = slot.available;
    if (isToday && slot.start_time) {
      const [h = 0, m = 0] = slot.start_time.split(":").map(Number);
      const slotMinutes = h * 60 + m;
      if (slotMinutes < currentMinutes) {
        available = false;
      }
    }
    return { ...slot, available };
  });

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(230px,0.85fr)]">
        <div className="min-w-0">
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="text-xs font-bold capitalize text-slate-800">{monthLabel}</p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Предыдущий месяц"
                disabled={isPreviousMonthDisabled}
                onClick={() =>
                  setVisibleMonth(
                    (month) => new Date(month.getFullYear(), month.getMonth() - 1, 1),
                  )
                }
                className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                aria-label="Следующий месяц"
                onClick={() =>
                  setVisibleMonth(
                    (month) => new Date(month.getFullYear(), month.getMonth() + 1, 1),
                  )
                }
                className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-emerald-300"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((weekday) => (
              <span
                className="py-1 text-[10px] font-semibold text-slate-400"
                key={weekday}
              >
                {weekday}
              </span>
            ))}
            {calendarDays.map((day, index) => {
              if (day === null) {
                return <span aria-hidden="true" className="aspect-square" key={`empty-${index}`} />;
              }

              const date = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), day);
              const dateValue = formatDateValue(date);
              const isSelected = dateValue === selectedDate;
              const isPast = dateValue < earliest;

              return (
                <button
                  aria-pressed={isSelected}
                  className={cn(
                    "aspect-square rounded-lg text-xs font-semibold transition",
                    isSelected
                      ? "bg-emerald-600 text-white shadow-xs"
                      : isPast
                        ? "cursor-not-allowed text-slate-300"
                        : "bg-white text-slate-700 hover:bg-emerald-50 hover:text-emerald-700",
                  )}
                  disabled={isPast}
                  key={dateValue}
                  onClick={() => onDateChange(dateValue)}
                  type="button"
                >
                  {day}
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-w-0 border-t border-slate-200 pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5">
          <p className="mb-3 text-xs font-bold text-slate-800">Доступное время</p>
          {isLoading ? (
            <div aria-busy="true" className="min-h-22" />
          ) : hasError ? (
            <div role="alert" className="text-sm text-rose-800">
              <p>Не удалось загрузить интервалы на выбранную дату.</p>
              <Button className="mt-3" type="button" onClick={onRetry}>Повторить загрузку интервалов</Button>
            </div>
          ) : processedSlots.some((slot) => slot.available) ? (
            <div className="grid grid-cols-2 gap-2">
              {processedSlots
                .filter((slot) => slot.available)
                .map((slot) => {
                  const isSelected = selectedSlotId === slot.id;

                  return (
                    <button
                      className={cn(
                        "min-h-10 rounded-lg border px-2 text-[11px] font-bold transition",
                        isSelected
                          ? "border-emerald-600 bg-emerald-600 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:border-emerald-300",
                      )}
                      key={slot.id}
                      aria-pressed={isSelected}
                      onClick={() => onSlotChange(slot.id)}
                      type="button"
                    >
                      {slot.label}
                    </button>
                  );
                })}
            </div>
          ) : (
            <p className="rounded-lg bg-white p-3 text-[11px] leading-relaxed text-slate-500">
              {isToday ? "На сегодня свободных интервалов больше нет." : "На выбранную дату нет доступных интервалов."} Выберите другой день.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

interface OrderSummaryProps {
  stockIssues: StockIssue[];
  incomplete: boolean;
  checkingCart: boolean;
  errorMessage: React.ReactNode;
  noticeMessage: string | null;
  onRemoveInvalidPromo: (() => void) | undefined;
  isPaymentAvailable: boolean;
  isRepricing: boolean;
  cart: CartResponse;
  currentUser?: UserMeResponse | null | undefined;
  deliveryCalculation: DeliveryCalculateResponse;
  deliveryPrice: string | null;
  isDeliveryUnavailable: boolean;
  deliveryType: "delivery" | "pickup";
  isPending: boolean;
  summary: CartSummaryResponse;
  itemsCount: number;
  itemsTotal: number;
  minOrderAmount: number;
  onRetryMinimum: (() => void) | undefined;
  marketingConsent: boolean;
  onMarketingConsentChange: (value: boolean) => void;
  pointsToSpend: number;
}

const OrderSummary = ({
  stockIssues,
  incomplete,
  checkingCart,
  errorMessage,
  noticeMessage,
  onRemoveInvalidPromo,
  isPaymentAvailable,
  cart,
  currentUser,
  deliveryCalculation,
  deliveryPrice,
  isDeliveryUnavailable,
  deliveryType,
  isPending,
  isRepricing,
  summary,
  itemsCount,
  itemsTotal,
  minOrderAmount,
  onRetryMinimum,
  marketingConsent,
  onMarketingConsentChange,
  pointsToSpend,
}: OrderSummaryProps) => {
  const { isMaintenance } = useDynamicStoreInfo();
  const closed = deliveryCalculation.order_window?.is_open === false;
  const blocked = closed && !deliveryCalculation.order_window?.opens_at;
  const orderLabel = closed ? "Оформить предзаказ" : "Создать заказ";
  const feedbackRef = useRef<HTMLDivElement>(null);
  const hasInvalidPromo = Boolean(onRemoveInvalidPromo);
  const stockBlocked = stockIssues.length > 0;
  useLayoutEffect(() => {
    if (!errorMessage && !noticeMessage) return;
    feedbackRef.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
    feedbackRef.current?.focus({ preventScroll: true });
  }, [errorMessage, noticeMessage]);
  const finalWithDelivery = Number(summary.final_price) - pointsToSpend + Number(deliveryPrice);
  const freeFrom = !isRepricing && deliveryCalculation.available && deliveryCalculation.free_delivery_from != null ? Number(deliveryCalculation.free_delivery_from) : null;
  const amountLeft = freeFrom === null ? 0 : Math.max(0, freeFrom - itemsTotal);
  const isMinOrderMet =
    itemsCount > 0 && itemsTotal >= minOrderAmount;

  return (
    <section
      className="border-border bg-bg-primary rounded-2xl border p-5 shadow-[0_14px_40px_rgb(20_28_18/0.08)]"
      id="checkout-step-6"
    >
      <h2 className="mb-5 text-xl font-bold text-slate-900">Ваш заказ</h2>

      <div className="max-h-[280px] space-y-4 overflow-y-auto pr-1">
        {cart.items.map((item) => {
          const issue = stockIssues.find(row => row.item.id === item.id);
          const { lineDiscount, originalTotal } = getCartItemPriceBreakdown(item);

          return (
            <div
              className="grid grid-cols-[48px_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[56px_minmax(0,1fr)_90px]"
              key={item.id}
            >
              <ProductThumb item={item} size={56} />
              <div className="min-w-0">
                <p className="truncate text-xs font-bold sm:text-sm">{item.name}</p>
                <p className="text-text-secondary text-xs">
                  {formatQuantity(item.quantity)} {item.unit}
                </p>
                <p className="text-text-secondary text-[11px]">
                  {toPriceFormat(item.price)} x {formatQuantity(item.quantity)}
                </p>
              </div>
              <div className="col-start-2 flex flex-col items-end text-right sm:col-start-auto">
                {!issue ? (
                  <>
                    {lineDiscount > 0 ? (
                      <>
                        <span className="text-[10px] text-slate-400 line-through">
                          {toPriceFormat(originalTotal)}
                        </span>
                        <span className="text-xs font-bold sm:text-sm">
                          {toPriceFormat(item.final_price)}
                        </span>
                        <span className="text-[10px] font-semibold text-rose-600">
                          −{toPriceFormat(lineDiscount)} скидка
                        </span>
                      </>
                    ) : (
                      <span className="text-xs font-bold sm:text-sm">
                        {toPriceFormat(item.final_price)}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-xs font-medium text-slate-500">
                    {issue.available === 0 ? "Нет в наличии" : "Проверьте количество"}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {stockBlocked ? (
        <p className="mt-4 border-t border-slate-200 pt-4 text-sm text-slate-600">
          Исправьте состав корзины. Мы пересчитаем скидки, доставку и итоговую сумму.
        </p>
      ) : (
        <div className="border-border mt-5 space-y-3 border-y py-4 text-xs sm:text-sm">
          <SummaryLine
            label={`Товары (${itemsCount})`}
            value={toPriceFormat(summary.subtotal || summary.final_price || "0")}
          />
          {Number(summary.discount_amount) > 0 ? (
            <SummaryLine
              label="Скидка на товары"
              value={`-${toPriceFormat(summary.discount_amount)}`}
              danger
            />
          ) : null}
          {summary.promo_code ? (
            <SummaryLine
              label={`Промокод (${summary.promo_code})`}
              value={`-${toPriceFormat(summary.promo_discount_amount)}`}
              danger
            />
          ) : null}
          {pointsToSpend > 0 && <SummaryLine label="Оплата бонусами" value={`-${toPriceFormat(pointsToSpend)}`} danger />}
          <SummaryLine
            label="Доставка"
            value={!isMinOrderMet ? "—" : isDeliveryUnavailable ? "Недоступна" : deliveryPrice === null ? "Уточняется" : Number(deliveryPrice) === 0 ? "Бесплатно" : toPriceFormat(deliveryPrice)}
          />
        </div>
      )}

      <div className="mt-4 flex items-end justify-between gap-4">
        <span className="text-xl font-bold">Итого</span>
        <span className="text-3xl font-black text-slate-900">
          {isRepricing || !deliveryCalculation.available || deliveryPrice === null ? "—" : toPriceFormat(finalWithDelivery)}
        </span>
      </div>

      {!stockBlocked && itemsTotal < minOrderAmount ? (
        <div role="status" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-medium text-amber-950">
          <div className="mb-1 flex items-center gap-1.5 font-bold text-amber-900">
            <AlertCircle size={15} className="shrink-0 text-amber-600" />
            <span>Минимальная сумма заказа — {toPriceFormat(minOrderAmount)}</span>
          </div>
          <p className="text-[11px] leading-relaxed text-amber-800">
            В корзине на <strong className="font-bold">{toPriceFormat(itemsTotal)}</strong>. Не
            хватает{" "}
            <strong className="font-bold text-emerald-800">
              {toPriceFormat(minOrderAmount - itemsTotal)}
            </strong>
            .
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 font-bold">
            <Link href={ROUTES.CATALOG} className="py-2 text-emerald-800 hover:underline">
              Добавить товары из каталога →
            </Link>
            {onRetryMinimum && (
              <button type="button" onClick={onRetryMinimum} className="py-2 text-amber-950 underline underline-offset-2">
                Повторить расчёт
              </button>
            )}
          </div>
        </div>
      ) : null}

      {errorMessage || noticeMessage ? (
        <div
          ref={feedbackRef}
          role={errorMessage ? "alert" : "status"}
          tabIndex={-1}
          className={cn("mt-4 scroll-mt-24 scroll-mb-28 rounded-lg border p-4 text-sm outline-none focus:ring-2 focus:ring-emerald-600", errorMessage ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-900")}
        >
          <div className="[overflow-wrap:anywhere]">{errorMessage || noticeMessage}</div>
          {onRemoveInvalidPromo ? (
            <Button type="button" className="mt-3" disabled={stockBlocked || checkingCart || isPending || isRepricing} onClick={onRemoveInvalidPromo}>
              Удалить недействительный промокод
            </Button>
          ) : null}
        </div>
      ) : null}

      <Button
        className="mt-5 h-14 w-full cursor-pointer text-base font-bold shadow-md shadow-emerald-700/20 aria-disabled:cursor-wait aria-disabled:opacity-50"
        type="submit"
        // A background cart check must block submission without dropping keyboard focus.
        aria-disabled={checkingCart || undefined}
        aria-busy={checkingCart || isPending || undefined}
        onClick={event => { if (checkingCart) event.preventDefault(); }}
        disabled={
          incomplete ||
          stockBlocked ||
          isRepricing ||
          isPending ||
          hasInvalidPromo ||
          isMaintenance ||
          !isPaymentAvailable ||
          blocked ||
          !deliveryCalculation.available ||
          deliveryPrice === null ||
          itemsCount === 0 ||
          !isMinOrderMet
        }
      >
        {stockBlocked ? (
          "Проверьте товары"
        ) : isRepricing ? (
          "Рассчитываем итог…"
        ) : isPending ? (
          <span className="flex items-center justify-center gap-2">
            <Loader2 className="animate-spin" size={18} />
            <span>Создание заказа...</span>
          </span>
        ) : hasInvalidPromo ? (
          "Удалите недействительный промокод"
        ) : itemsCount === 0 ? (
          "Корзина пуста"
        ) : !isMinOrderMet ? (
          `Минимум ${toPriceFormat(minOrderAmount)}`
        ) : isDeliveryUnavailable ? (
          "Проверьте адрес доставки"
        ) : blocked ? (
          "Магазин закрыт"
        ) : (
          <span className="relative flex items-center justify-center">
            {checkingCart ? <Loader2 aria-hidden="true" className="absolute -left-6 animate-spin" size={16} /> : null}
            {orderLabel}
          </span>
        )}
      </Button>

      {/* Прогресс-бар бесплатной доставки */}
      {freeFrom !== null && freeFrom > 0 && deliveryType === "delivery" ? (
        <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/60 p-3 text-xs">
          <div className="mb-1.5 flex items-center justify-between text-slate-700">
            <span className="text-[11px] font-semibold">
              {amountLeft === 0 ? "Бесплатная доставка активна! 🎉" : "До бесплатной доставки:"}
            </span>
            <span className="text-[11px] font-black text-emerald-800">
              {amountLeft === 0 ? "0 ₽" : toPriceFormat(amountLeft)}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-emerald-200/50">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-300"
              style={{
                width: `${Math.min(100, Math.max(5, (itemsTotal / freeFrom) * 100))}%`,
              }}
            />
          </div>
        </div>
      ) : null}

      {/* Юридический комплаенс 152-ФЗ без единого принудительного чекбокса */}
      <p className="mt-3.5 text-center text-[11px] leading-relaxed text-slate-500">
        Нажимая «{orderLabel}», вы соглашаетесь с условиями{" "}
        <Link
          className="font-semibold text-emerald-700 hover:underline"
          href={ROUTES.OFFER}
          target="_blank"
        >
          Публичной оферты
        </Link>{" "}
        и даете{" "}
        <Link
          className="font-semibold text-emerald-700 hover:underline"
          href={ROUTES.PERSONAL_DATA_CONSENT}
          target="_blank"
        >
          Согласие на обработку персональных данных
        </Link>{" "}
        в соответствии с{" "}
        <Link
          className="font-semibold text-emerald-700 hover:underline"
          href={ROUTES.PRIVACY}
          target="_blank"
        >
          Политикой конфиденциальности
        </Link>
        .
      </p>

      {/* Опциональное согласие на маркетинговые рассылки (38-ФЗ) */}
      {currentUser?.marketing_consent === false ? (
        <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-[11px] text-slate-600 select-none">
          <input
            type="checkbox"
            checked={marketingConsent}
            onChange={(e) => onMarketingConsentChange(e.target.checked)}
            className="mt-0.5 size-4 rounded accent-emerald-600"
          />
          <span>Получать персональные скидки, промокоды и уведомления об акциях (38-ФЗ)</span>
        </label>
      ) : null}
    </section>
  );
};

interface SummaryLineProps {
  label: string;
  value: string;
  danger?: boolean;
}

const SummaryLine = ({ danger = false, label, value }: SummaryLineProps) => {
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <span className="text-text-secondary">{label}</span>
      <span className={cn("font-semibold", danger && "text-error")}>{value}</span>
    </div>
  );
};

interface CheckoutBenefitsProps {
  itemsTotal: number;
  freeFrom: number | null;
  paymentText: string;
}

const CheckoutBenefits = ({ itemsTotal, freeFrom, paymentText }: CheckoutBenefitsProps) => {
  const amountLeft = freeFrom === null ? 0 : Math.max(0, freeFrom - itemsTotal);
  const isFree = freeFrom !== null && itemsTotal >= freeFrom;

  return (
    <section className="border-border bg-bg-primary divide-border overflow-hidden rounded-2xl border shadow-[0_12px_34px_rgb(20_28_18/0.05)]">
      {freeFrom !== null && <div className="flex items-start gap-4 bg-gradient-to-r from-emerald-50/70 to-teal-50/40 p-5">
        <span className="shrink-0 text-emerald-600">
          <Truck size={24} />
        </span>
        <div>
          <p className="text-sm font-bold text-slate-900">
            {isFree ? "Бесплатная доставка активна! 🎉" : "До бесплатной доставки"}
          </p>
          {isFree ? (
            <p className="mt-1 text-xs text-slate-600">Ваш заказ доставляется курьером за 0 ₽</p>
          ) : (
            <p className="mt-1 text-xs text-slate-600">
              Не хватает {toPriceFormat(amountLeft)} ·{" "}
              <Link href={ROUTES.CATALOG} className="font-bold text-emerald-700 hover:underline">
                Вернуться в каталог
              </Link>
            </p>
          )}
        </div>
      </div>}
      <Benefit
        icon={<ShieldCheck size={24} />}
        title="Способы оплаты"
        text={paymentText}
      />
      <Benefit
        icon={<PackageCheck size={24} />}
        title="Гарантия свежести"
        text="Проверьте товар при получении. Условия возврата указаны в публичной оферте."
      />
      <Benefit
        icon={<LockKeyhole size={24} />}
        title="Защита данных (152-ФЗ)"
        text="Ваши персональные данные защищены законом"
      />
    </section>
  );
};

interface BenefitProps {
  icon: React.ReactNode;
  text: string;
  title: string;
}

const Benefit = ({ icon, text, title }: BenefitProps) => {
  return (
    <div className="flex items-start gap-4 p-5">
      <span className="text-accent-primary shrink-0">{icon}</span>
      <div>
        <p className="font-bold">{title}</p>
        <p className="text-text-secondary mt-1 text-sm">{text}</p>
      </div>
    </div>
  );
};

interface ProductThumbProps {
  item: CartItemResponse;
  size?: number;
}

const ProductThumb = ({ item, size = 56 }: ProductThumbProps) => {
  const [hasError, setHasError] = useState(false);

  return (
    <div
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50 shadow-2xs"
      style={{
        height: `${size}px`,
        width: `${size}px`,
        minWidth: `${size}px`,
        minHeight: `${size}px`,
      }}
    >
      {item.preview_image_url && !hasError ? (
        <Image
          alt={item.name}
          className="h-full w-full object-cover transition-transform duration-200 hover:scale-105"
          height={size}
          unoptimized
          src={item.preview_image_url}
          width={size}
          onError={() => setHasError(true)}
        />
      ) : (
        <ShoppingBag className="text-emerald-600/70" size={Math.round(size / 2.3)} />
      )}
    </div>
  );
};

const ChangedItems = ({ before, after }: { before: CartItemResponse[]; after: CartItemResponse[] }) => {
  const old = new Map(before.map(item => [item.product_id, item]));
  const current = new Map(after.map(item => [item.product_id, item]));
  const changes: string[] = [];
  const amount = (item: CartItemResponse) => `${formatQuantity(item.quantity)}\u00a0${item.unit}`;
  for (const item of before) {
    const next = current.get(item.product_id);
    if (!next) changes.push(`Убрано · ${item.name} · ${amount(item)}`);
    else if (Number(item.quantity) !== Number(next.quantity)) {
      changes.push(`${next.name} · ${amount(item)} → ${amount(next)}`);
    }
  }
  for (const item of after) {
    if (!old.has(item.product_id)) changes.push(`Добавлено · ${item.name} · ${amount(item)}`);
  }
  return (
    <>
      <strong>Корзина изменилась. Заказ не создан.</strong>
      {changes.length > 0 && (
        <ul className="my-2 space-y-1">
          {changes.slice(0, 4).map((text, index) => <li key={index}>{text}</li>)}
          {changes.length > 4 && <li>Ещё изменений · {changes.length - 4}</li>}
        </ul>
      )}
      <p>{changes.length
        ? "Проверьте состав и подтвердите заказ ещё раз."
        : "Обновите корзину и проверьте состав перед оформлением."}</p>
    </>
  );
};

const formatQuantity = (value: number | string): string => {
  const numberValue = Number(value);

  if (!Number.isFinite(numberValue)) {
    return String(value);
  }

  return numberValue.toLocaleString("ru-RU", { maximumFractionDigits: 3 });
};

const getCartItemPriceBreakdown = (item: CartItemResponse) => {
  const quantity = Number(item.quantity) || 0;
  const oldUnitPrice = Number(item.old_price ?? item.price) || 0;
  const originalTotal = Math.max(Number(item.total_price) || 0, oldUnitPrice * quantity);
  const finalTotal = Number(item.final_price) || 0;

  return {
    originalTotal,
    lineDiscount: Math.max(0, originalTotal - finalTotal),
  };
};

const formatDateValue = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
};

const parseDateValue = (value: string): Date => {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
};
