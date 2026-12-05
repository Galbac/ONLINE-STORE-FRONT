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
  } = usePushNotifications();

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
    pathname.startsWith("/admin") ||
    pathname.startsWith("/profile/notifications")
  ) {
    return null;
  }

  return (
    <aside
      aria-label="Включение push-уведомлений"
      className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[60] max-h-[calc(100dvh-8rem-env(safe-area-inset-bottom))] overflow-y-auto rounded-2xl border border-emerald-200 bg-white p-4 shadow-xl sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[min(26rem,calc(100vw-2.5rem))]"
    >
      <button
        type="button"
        onClick={dismissBanner}
        aria-label="Позже"
        className="absolute top-2 right-2 flex size-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
      >
        <X size={17} />
      </button>
      <div className="flex items-start gap-3 pr-6">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
          <BellRing size={20} />
        </span>
        <div>
          <p className="font-bold text-slate-900">Не пропускайте новости о заказе</p>
          <p className="mt-1 text-sm leading-5 text-slate-600">
            Сообщим об оплате, отмене, готовности и доставке заказа.
          </p>
        </div>
      </div>
      {!isSubscribed && (permission === "default" || permission === "granted") && (
        <Button
          onClick={() => void requestPermission()}
          disabled={isLoading}
          className="mt-4 min-h-11 w-full justify-center gap-2 bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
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
        onClick={dismissBanner}
        className="mt-3 block py-2 text-center text-sm font-medium text-emerald-700 underline underline-offset-4"
      >
        Настройки уведомлений
      </Link>
    </aside>
  );
};
