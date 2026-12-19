"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BellRing, X } from "lucide-react";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { isAppStandalone } from "@/shared/lib/pwa-install";
import { getStoredAccessToken, getStoredRefreshToken } from "@/shared/ui/auth-guard";
import { Button } from "@/shared/ui/button/Button";

export const PushPermissionPrompt = () => {
  const pathname = usePathname() || "";
  const [isAuth, setIsAuth] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const {
    feedback,
    permission,
    isSubscribed,
    isLoading,
    isBannerDismissed,
    requestPermission,
    dismissBanner,
  } = usePushNotifications({ reconnect: true });

  useEffect(() => {
    const updateAuth = () => setIsAuth(Boolean(getStoredAccessToken() || getStoredRefreshToken()));
    const syncDevice = () => {
      setStandalone(isAppStandalone());
    };
    updateAuth();
    syncDevice();
    const displayMode = window.matchMedia("(display-mode: standalone)");
    displayMode.addEventListener("change", syncDevice);
    window.addEventListener("focus", syncDevice);
    window.addEventListener("storage", syncDevice);
    window.addEventListener("grocery-auth-changed", updateAuth);
    window.addEventListener("focus", updateAuth);
    window.addEventListener("storage", updateAuth);
    return () => {
      displayMode.removeEventListener("change", syncDevice);
      window.removeEventListener("focus", syncDevice);
      window.removeEventListener("storage", syncDevice);
      window.removeEventListener("grocery-auth-changed", updateAuth);
      window.removeEventListener("focus", updateAuth);
      window.removeEventListener("storage", updateAuth);
    };
  }, []);

  if (
    !isAuth ||
    standalone ||
    permission === "loading" ||
    (permission !== "default" && (!feedback || isSubscribed)) ||
    isBannerDismissed ||
    !(pathname === "/checkout/success" || pathname.startsWith("/profile/orders/"))
  ) {
    return null;
  }

  return (
    <aside
      data-store-prompt="push"
      aria-label="Включение push-уведомлений"
      className="relative mx-auto mt-3 flex w-[calc(100%-2rem)] max-w-5xl flex-wrap items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 pr-12 sm:px-5 sm:pr-14"
    >
      <button
        type="button"
        onClick={dismissBanner}
        aria-label="Позже"
        className="absolute top-1 right-1 flex size-11 items-center justify-center rounded-lg text-slate-600 hover:bg-emerald-100 hover:text-slate-900"
      >
        <X size={17} />
      </button>
      <div className="flex flex-1 basis-72 items-center gap-3">
        <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 sm:flex">
          <BellRing size={20} />
        </span>
        <div>
          <p className="font-bold text-slate-900">Уведомления о заказе</p>
          <p className="text-sm leading-5 text-slate-600">
            Сообщим об оплате, готовности и доставке.
          </p>
        </div>
      </div>
      {!isSubscribed && (permission === "default" || permission === "granted") && (
        <Button
          onClick={() => void requestPermission()}
          disabled={isLoading}
          className="min-h-11 max-w-full justify-center gap-2 bg-emerald-700 font-semibold text-white hover:bg-emerald-800"
        >
          <BellRing size={16} />
          {isLoading ? "Подключаем…" : "Включить уведомления"}
        </Button>
      )}
      {isSubscribed && (
        <p className="mt-3 text-sm font-medium text-emerald-700">Push-уведомления подключены.</p>
      )}
      {permission === "denied" && (
        <p className="mt-3 text-sm text-slate-600">
          Уведомления заблокированы. Разрешите их в настройках браузера или приложения на телефоне и
          вернитесь сюда.
        </p>
      )}
      {permission === "unsupported" && (
        <p className="mt-3 text-sm text-slate-600">
          Push недоступен в этом браузере. На iPhone установите приложение на экран «Домой» и
          откройте его оттуда. Если оно уже установлено, проверьте обновления iOS.
        </p>
      )}
      {feedback && (
        <p role="status" className="mt-3 text-sm text-slate-700">
          {feedback}
        </p>
      )}
      <Link
        href="/profile/notifications"
        prefetch={false}
        onClick={dismissBanner}
        className="inline-flex min-h-11 items-center text-sm font-medium text-emerald-800 underline underline-offset-4"
      >
        Настройки
      </Link>
    </aside>
  );
};
