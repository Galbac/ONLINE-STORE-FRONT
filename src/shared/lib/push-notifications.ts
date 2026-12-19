import { apiClient, ensureAccessToken } from "@/shared/api/client";

// Web Push & PWA utilities

const PENDING_UNSUBSCRIBE_KEY = "grocery_push_pending_unsubscribe";
const PUSH_CONNECTION_TIMEOUT_MS = 30_000;
let pendingUnsubscribeEndpoint: string | null = null;

async function waitForPushOperation<T>(operation: Promise<T>): Promise<T> {
  let timeoutId: number | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timeoutId = window.setTimeout(() => reject(new Error(
          "Подключение уведомлений заняло слишком много времени. Проверьте интернет и попробуйте снова.",
        )), PUSH_CONNECTION_TIMEOUT_MS);
      }),
    ]);
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function getPendingUnsubscribeEndpoint(): string | null {
  try {
    return pendingUnsubscribeEndpoint ?? localStorage.getItem(PENDING_UNSUBSCRIBE_KEY);
  } catch {
    return pendingUnsubscribeEndpoint;
  }
}

function setPendingUnsubscribeEndpoint(endpoint: string | null): void {
  pendingUnsubscribeEndpoint = endpoint;
  try {
    if (endpoint) localStorage.setItem(PENDING_UNSUBSCRIBE_KEY, endpoint);
    else localStorage.removeItem(PENDING_UNSUBSCRIBE_KEY);
  } catch {
    // Keep the pending browser operation in memory when storage is unavailable.
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/\-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }

  try {
    const registration = await navigator.serviceWorker.register("/sw.js", {
      scope: "/",
    });
    return registration;
  } catch (err) {
    console.warn("Failed to register Service Worker:", err);
    return null;
  }
}

export function isPushSupported(): boolean {
  if (typeof window === "undefined") return false;
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function requestPushPermission(): Promise<NotificationPermission> {
  // Start the native prompt in the original click gesture, before any async work.
  return Notification.permission === "default"
    ? waitForPushOperation(Notification.requestPermission())
    : Promise.resolve(Notification.permission);
}

export async function getPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported() || Notification.permission !== "granted") return null;
  try {
    const reg = await waitForPushOperation(navigator.serviceWorker.getRegistration("/"));
    if (!reg) return null;
    return await waitForPushOperation(reg.pushManager.getSubscription());
  } catch {
    return null;
  }
}

export async function subscribeToPush(): Promise<{ success: boolean; error?: string }> {
  if (!isPushSupported()) {
    return { success: false, error: "Уведомления не поддерживаются вашим браузером" };
  }

  try {
    const permission = await requestPushPermission();
    if (permission !== "granted") {
      return { success: false, error: permission === "denied"
        ? "Уведомления заблокированы. Разрешите их в настройках браузера или приложения на телефоне."
        : "Разрешение не выдано. Вы можете включить уведомления позже." };
    }
    await ensureAccessToken();

    const registration = await waitForPushOperation(registerServiceWorker());
    if (!registration) {
      throw new Error("Не удалось зарегистрировать Service Worker для push-уведомлений");
    }
    const reg = await waitForPushOperation(navigator.serviceWorker.ready);
    let subscription = await waitForPushOperation(reg.pushManager.getSubscription());
    if (getPendingUnsubscribeEndpoint()) {
      if (subscription?.endpoint === getPendingUnsubscribeEndpoint()) {
        return { success: false, error: "Повторите отключение уведомлений на этом устройстве." };
      }
      setPendingUnsubscribeEndpoint(null);
    }

    if (!subscription) {
      // 1. Получаем публичный VAPID ключ с бэкенда
      const { public_key } = await apiClient.get<{ public_key: string }>(
        "/api/notifications/push/vapid-public-key",
      );
      if (!public_key) throw new Error("Уведомления пока недоступны");

      // 2. Подписываемся в браузере
      const applicationServerKey = urlBase64ToUint8Array(public_key);
      subscription = await waitForPushOperation(reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey as unknown as BufferSource,
      }));
    }

    // 3. Отправляем ключи на наш сервер
    const subJson = subscription.toJSON();
    await apiClient.post("/api/notifications/push/subscribe", {
      endpoint: subscription.endpoint,
      keys: { p256dh: subJson.keys?.p256dh || "", auth: subJson.keys?.auth || "" },
      user_agent: navigator.userAgent,
    });
    const status = await apiClient.get<{ enabled: boolean; is_subscribed: boolean }>(
      "/api/notifications/push/status",
      { endpoint: subscription.endpoint },
    );
    if (!status.enabled || !status.is_subscribed)
      throw new Error("Отправка уведомлений пока недоступна. Попробуйте позже.");

    window.dispatchEvent(new CustomEvent("grocery-push-changed", { detail: { subscribed: true } }));
    return { success: true };
  } catch (error: unknown) {
    console.error("Push subscribe error:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Ошибка подключения уведомлений",
    };
  }
}

export async function unsubscribeFromPush(): Promise<boolean> {
  if (!isPushSupported()) return false;
  if (Notification.permission !== "granted") return true;
  try {
    const reg = await waitForPushOperation(navigator.serviceWorker.getRegistration("/"));
    if (!reg) {
      setPendingUnsubscribeEndpoint(null);
      return true;
    }
    const subscription = await waitForPushOperation(reg.pushManager.getSubscription());
    if (subscription) {
      const endpoint = subscription.endpoint;
      const { getStoredAccessToken, getStoredRefreshToken } =
        await import("@/shared/ui/auth-guard");
      if (getStoredAccessToken() || getStoredRefreshToken())
        await apiClient.post("/api/notifications/push/unsubscribe", { endpoint });

      setPendingUnsubscribeEndpoint(endpoint);
      const removed = await waitForPushOperation(subscription.unsubscribe());
      if (!removed && await waitForPushOperation(reg.pushManager.getSubscription())) return false;
    }
    setPendingUnsubscribeEndpoint(null);
    return true;
  } catch (error) {
    console.error("Unsubscribe error:", error);
    return false;
  } finally {
    window.dispatchEvent(new Event("grocery-push-changed"));
  }
}

export async function isPushSubscribedForAccount(): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== "granted") return false;
  const { getStoredAccessToken, getStoredRefreshToken } = await import("@/shared/ui/auth-guard");
  if (!getStoredAccessToken() && !getStoredRefreshToken()) return false;
  const subscription = await getPushSubscription();
  if (!subscription) return false;
  if (getPendingUnsubscribeEndpoint() === subscription.endpoint) return true;
  await ensureAccessToken();
  const status = await apiClient.get<{ enabled: boolean; is_subscribed: boolean }>(
    "/api/notifications/push/status",
    { endpoint: subscription.endpoint },
  );
  return getPendingUnsubscribeEndpoint() === subscription.endpoint || (status.enabled && status.is_subscribed);
}
