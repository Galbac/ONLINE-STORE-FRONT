"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { notificationApi } from "@/entities/notification";
import { usePathname, useSearchParams } from "next/navigation";
import { orderApi, type OrderDetailResponse, type OrderStatusResponse, type OrderTrackingResponse } from "@/entities/order";
import { paymentApi, type PaymentDetailResponse } from "@/entities/payment";
import { isApiErrorStatus } from "@/shared/api";
import { ensureAccessToken, redirectToLogin } from "@/shared/api/client";
import { ROUTES } from "@/shared/config";
import {
  AuthGuard,
  Button,
  PageLoading,
  clearStoredAuth,
  getStoredAccessToken,
  Container,
} from "@/shared/ui";
import { Footer } from "@/widgets/footer";
import { ProfileOrderDetailsView } from "./ProfileOrderDetailsView";

interface ProfileOrderDetailsPageProps {
  orderId: number;
}

interface ProfileOrderDetailsPageState {
  order: OrderDetailResponse | null;
  payment: PaymentDetailResponse | null;
  paymentUnavailable: boolean;
  status: OrderStatusResponse | null;
  tracking: OrderTrackingResponse | null;
  viewStatus: "loading" | "ready" | "unavailable" | "error";
}

export const ProfileOrderDetailsPage = ({ orderId }: ProfileOrderDetailsPageProps) => {
  const pathname = usePathname();
  const notice = useSearchParams().get("notice");
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<ProfileOrderDetailsPageState>({
    order: null,
    payment: null,
    paymentUnavailable: false,
    status: null,
    tracking: null,
    viewStatus: "loading",
  });

  useEffect(() => {
    let isActive = true;

    const loadOrder = async (): Promise<void> => {
      try {
        const accessToken = await ensureAccessToken();
        if (!accessToken || !isActive) return;
        let [order, status, tracking] = await Promise.all([
          orderApi.getById(orderId, accessToken),
          orderApi.getStatus(orderId, accessToken),
          orderApi.getTracking(orderId, accessToken).catch(() => null),
        ]);
        let payment: PaymentDetailResponse | null = null;
        let paymentUnavailable = false;
        if (order.payment) {
          try {
            payment = await paymentApi.getById(order.payment.id, accessToken);
          } catch (error) {
            if (isApiErrorStatus(error, 401)) throw error;
            paymentUnavailable = true;
          }
          if (payment && (payment.status !== order.payment.status ||
            (order.status === "pending_payment" && ["paid", "succeeded", "success"].includes(payment.status)))) {
            [order, status] = await Promise.all([
              orderApi.getById(orderId, accessToken),
              orderApi.getStatus(orderId, accessToken),
            ]);
          }
        }

        if (isActive) {
          setState({ order, payment, paymentUnavailable, status, tracking, viewStatus: "ready" });
        }
      } catch (error) {
        if (!isActive) {
          return;
        }

        if (isApiErrorStatus(error, 401)) {
          clearStoredAuth();
          redirectToLogin();
          return;
        }

        const unavailable = isApiErrorStatus(error, 404) || isApiErrorStatus(error, 403);
        setState((currentState) => ({ ...currentState, viewStatus: unavailable ? "unavailable" : "error" }));
      }
    };

    void loadOrder();

    return () => {
      isActive = false;
    };
  }, [orderId, pathname, attempt]);

  useEffect(() => {
    if (!notice || !/^[1-9]\d*$/.test(notice) || !Number.isSafeInteger(Number(notice))) return;
    if (state.viewStatus !== "ready" || state.order?.id !== orderId) return;
    let active = true;
    void notificationApi.markAsRead(Number(notice), getStoredAccessToken(), orderId).then(() => {
      if (active) window.dispatchEvent(new CustomEvent("customer-notifications-changed"));
    }).catch(() => {
      // Старое уведомление не должно мешать просмотру доступного заказа.
    });
    return () => { active = false; };
  }, [notice, orderId, state.order?.id, state.viewStatus]);

  const content =
    state.viewStatus === "ready" && state.order && state.status ? (
      <ProfileOrderDetailsView
        key={state.order.id}
        initialOrder={state.order}
        initialPayment={state.payment}
        initialPaymentUnavailable={state.paymentUnavailable}
        initialStatus={state.status}
        initialTracking={state.tracking}
      />
    ) : state.viewStatus === "loading" ? (
      <PageLoading />
    ) : (
      <ProfileOrderDetailsError
        unavailable={state.viewStatus === "unavailable"}
        onRetry={() => {
          setState((current) => ({ ...current, viewStatus: "loading" }));
          setAttempt((value) => value + 1);
        }}
      />
    );

  return (
    <AuthGuard fallback={<PageLoading />}>
      {content}
      {state.viewStatus !== "loading" ? <Footer showAdvantages={false} /> : null}
    </AuthGuard>
  );
};

const ProfileOrderDetailsError = ({ unavailable, onRetry }: { unavailable: boolean; onRetry: () => void }) => {
  return (
    <main className="bg-bg-primary min-h-[70vh]">
      <Container className="py-10 md:py-14">
        <section className="border-border max-w-2xl rounded-lg border bg-white p-6 shadow-[0_14px_40px_rgb(20_28_18/0.06)] md:p-9">
          <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">
            {unavailable ? "Заказ недоступен" : "Не удалось загрузить заказ"}
          </h1>
          <p role="alert" className="text-text-secondary mt-4 leading-7">
            {unavailable
              ? "Проверьте ссылку или выберите заказ из списка в своём профиле."
              : "Попробуйте загрузить данные ещё раз."}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {!unavailable && <Button onClick={onRetry}>Повторить загрузку</Button>}
            <Link className="inline-flex min-h-11 items-center font-semibold text-emerald-700 hover:underline" href={ROUTES.PROFILE_ORDERS}>
              Мои заказы
            </Link>
          </div>
        </section>
      </Container>
    </main>
  );
};
