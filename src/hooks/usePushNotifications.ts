"use client";

import { useCallback, useEffect, useState } from "react";
import { apiClient, ensureAccessToken } from "@/shared/api/client";
import {
  getPushSubscription,
  isPushSubscribedForAccount,
  isPushSupported,
  subscribeToPush,
  unsubscribeFromPush,
} from "@/shared/lib/push-notifications";
import { getStoredAccessToken, getStoredRefreshToken } from "@/shared/ui";
import { PWA_SETUP_CHANGED_EVENT, hasPwaPushOptIn, setPwaPushOptIn } from "@/shared/lib/pwa-setup";

export type PushPermissionStatus = "loading" | "default" | "granted" | "denied" | "unsupported";

const STORAGE_BANNER_KEY = "grocery_push_banner_dismissed";

export interface UsePushNotificationsReturn {
  feedback: string | null;
  permission: PushPermissionStatus;
  isSubscribed: boolean;
  isLoading: boolean;
  isTesting: boolean;
  isBannerDismissed: boolean;
  requestPermission: () => Promise<boolean>;
  togglePush: () => Promise<void>;
  sendTestPush: () => Promise<void>;
  dismissBanner: () => void;
}

export function usePushNotifications({ reconnect = false } = {}): UsePushNotificationsReturn {
  const [feedback, setFeedback] = useState<string | null>(null);
  const [permission, setPermission] = useState<PushPermissionStatus>("loading");
  const [isSubscribed, setIsSubscribed] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isTesting, setIsTesting] = useState<boolean>(false);
  const [isBannerDismissed, setIsBannerDismissed] = useState<boolean>(true); // Безопасно для SSR

  useEffect(() => {
    if (typeof window === "undefined") return;

    try {
      const storedDismissal = localStorage.getItem(STORAGE_BANNER_KEY);
      const dismissedAt = storedDismissal === "true" ? Date.now() : Number(storedDismissal);
      if (storedDismissal === "true") localStorage.setItem(STORAGE_BANNER_KEY, String(dismissedAt));
      setIsBannerDismissed(
        Number.isFinite(dismissedAt) && dismissedAt > 0 &&
          Date.now() - dismissedAt < 3 * 24 * 60 * 60 * 1000,
      );
    } catch {
      setIsBannerDismissed(false);
    }

    if (!isPushSupported()) {
      setPermission("unsupported");
      return;
    }
  }, []);

  useEffect(() => {
    if (!isPushSupported()) return;
    let revision = 0;
    const sync = (event?: Event) => {
      const current = ++revision;
      setPermission(Notification.permission);
      if (event instanceof CustomEvent && event.detail?.subscribed === true) {
        setIsSubscribed(Notification.permission === "granted");
        return;
      }
      void isPushSubscribedForAccount().catch(() => false).then((value) => {
        if (current === revision) setIsSubscribed(value);
      });
    };
    const syncAccount = async () => {
      if (
        reconnect &&
        Notification.permission === "granted" &&
        (getStoredAccessToken() || getStoredRefreshToken()) &&
        (hasPwaPushOptIn() || (await getPushSubscription()))
      ) {
        const { success } = await subscribeToPush();
        if (success) return;
      }
      sync();
    };
    void syncAccount();
    window.addEventListener("grocery-auth-changed", syncAccount);
    window.addEventListener(PWA_SETUP_CHANGED_EVENT, syncAccount);
    window.addEventListener("focus", sync);
    window.addEventListener("grocery-push-changed", sync);
    return () => {
      revision++;
      window.removeEventListener("grocery-auth-changed", syncAccount);
      window.removeEventListener(PWA_SETUP_CHANGED_EVENT, syncAccount);
      window.removeEventListener("focus", sync);
      window.removeEventListener("grocery-push-changed", sync);
    };
  }, [reconnect]);

  const dismissBanner = useCallback(() => {
    setIsBannerDismissed(true);
    if (typeof window !== "undefined") {
      try { localStorage.setItem(STORAGE_BANNER_KEY, String(Date.now())); } catch { /* Dismiss for this session. */ }
    }
  }, []);

  const requestPermission = useCallback(async (): Promise<boolean> => {
    if (typeof window === "undefined" || !isPushSupported()) {
      return false;
    }

    setFeedback(null);
    setIsLoading(true);
    try {
      const res = await subscribeToPush();
      const currentPermission = Notification.permission as PushPermissionStatus;
      setPermission(currentPermission);

      if (res.success) {
        setIsSubscribed(true);
        setFeedback("Уведомления включены на этом устройстве.");
        return true;
      } else {
        setFeedback(res.error || "Не удалось включить уведомления.");
        return false;
      }
    } catch {
      setFeedback("Не удалось подключиться. Попробуйте ещё раз.");
      return false;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const togglePush = useCallback(async () => {
    if (typeof window === "undefined" || !isPushSupported()) return;

    setFeedback(null);
    setIsLoading(true);
    try {
      if (isSubscribed) {
        const ok = await unsubscribeFromPush();
        if (ok) {
          setPwaPushOptIn(false);
          setIsSubscribed(false);
          setFeedback("Уведомления отключены на этом устройстве.");
        } else {
          setFeedback("Не удалось изменить подписку. Попробуйте ещё раз.");
        }
      } else {
        const res = await subscribeToPush();
        const currentPermission = Notification.permission as PushPermissionStatus;
        setPermission(currentPermission);
        if (res.success) {
          setIsSubscribed(true);
        } else {
          setFeedback("Не удалось изменить подписку. Попробуйте ещё раз.");
        }
      }
    } finally {
      setIsLoading(false);
    }
  }, [isSubscribed]);

  const sendTestPush = useCallback(async () => {
    setFeedback(null);
    setIsTesting(true);
    try {
      await ensureAccessToken();
      const data = await apiClient.post<
        { title: string; body: string; url: string },
        { success: boolean; message: string }
      >("/api/notifications/push/test", {
        title: "Проверка уведомлений",
        body: "Уведомления о заказах будут появляться здесь.",
        url: "/profile/notifications",
      });
      if (data.success) {
        setFeedback("Проверочное уведомление отправлено. Посмотрите уведомления на устройстве.");
      } else {
        setFeedback(
          data.message || "Не удалось отправить уведомление. Подключите уведомления повторно.",
        );
      }
    } catch {
      setFeedback("Не удалось отправить уведомление. Проверьте подключение.");
    } finally {
      setIsTesting(false);
    }
  }, []);

  return {
    feedback,
    permission,
    isSubscribed,
    isLoading,
    isTesting,
    isBannerDismissed,
    requestPermission,
    togglePush,
    sendTestPush,
    dismissBanner,
  };
}
