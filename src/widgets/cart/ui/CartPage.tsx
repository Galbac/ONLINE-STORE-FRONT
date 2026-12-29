"use client";

import { useStoreBranch } from "@/entities/delivery";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  cartApi,
  emptyCartResponse,
  type CartResponse,
} from "@/entities/cart";
import { isApiErrorStatus } from "@/shared/api";
import { AuthGuard, PageLoading, clearStoredAuth, Container, getLoginRedirectHref } from "@/shared/ui";
import { Footer } from "@/widgets/footer";
import { CartView } from "./CartView";

interface CartPageState {
  cart: CartResponse;
  status: "loading" | "ready" | "error";
}

export const CartPage = ({ couponId = null }: { couponId?: number | null }) => {
  const selectedStoreId = useStoreBranch((state) => state.selectedStore?.id);
  const pathname = usePathname();
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<CartPageState>({
    cart: emptyCartResponse,
    status: "loading",
  });

  useEffect(() => {
    if (selectedStoreId !== useStoreBranch.getState().selectedStore?.id) return;
    let isActive = true;
    setState((current) => ({ ...current, status: "loading" }));

    const loadCart = async (): Promise<void> => {
      try {
        const cart = await cartApi.get();

        if (isActive) {
          setState({ cart, status: "ready" });
        }
      } catch (error) {
        if (!isActive) {
          return;
        }

        if (isApiErrorStatus(error, 401)) {
          clearStoredAuth();
          router.replace(getLoginRedirectHref(couponId ? "/cart?coupon=" + couponId : pathname || "/cart"));
          return;
        }

        setState((currentState) => ({ ...currentState, status: "error" }));
      }
    };

    void loadCart();

    return () => {
      isActive = false;
    };
  }, [attempt, pathname, router, selectedStoreId, couponId]);

  return (
    <>
      <AuthGuard fallback={<PageLoading />}>
        {state.status === "ready" ? (
          <CartView key={couponId} initialCart={state.cart} couponId={couponId} />
        ) : state.status === "loading" ? (
          <PageLoading />
        ) : (
          <CartError onRetry={() => setAttempt((value) => value + 1)} />
        )}
      </AuthGuard>
      <Footer />
      {state.status === "ready" && state.cart.items.length > 0 ? (
        <div aria-hidden="true" className="hidden h-[calc(80px+var(--sab,0px))] lg:block xl:hidden" />
      ) : null}
    </>
  );
};

const CartError = ({ onRetry }: { onRetry: () => void }) => {
  return (
    <main className="bg-bg-primary min-h-[70vh]">
      <Container className="py-10 md:py-14">
        <section className="border-border max-w-2xl rounded-lg border bg-white p-6 shadow-[0_14px_40px_rgb(20_28_18/0.06)] md:p-9">
          <h1 className="text-text-primary text-3xl font-bold">
            Не удалось загрузить корзину
          </h1>
          <p role="alert" className="text-text-secondary mt-4 leading-7">
            Проверьте подключение к интернету и попробуйте ещё раз.
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-6 min-h-11 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-800"
          >
            Повторить попытку
          </button>
        </section>
      </Container>
    </main>
  );
};
