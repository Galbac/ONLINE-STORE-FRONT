import { apiClient, ensureAccessToken } from "@/shared/api/client";

// Web Push & PWA utilities

const PENDING_UNSUBSCRIBE_KEY = "grocery_push_pending_unsubscribe";
const PUSH_CONNECTION_TIMEOUT_MS = 30_000;
type PushAccount = "customer" | "staff";
// A push subscription belongs to a service worker registration. Keep both sign-ins independent.
const staffScope = "/admin/push-device/";
const scopeFor = (account: PushAccount) => account === "staff" ? staffScope : "/";
const pending: Record<PushAccount, string | null> = { customer: null, staff: null };
const pendingKey = (account: PushAccount) => account === "staff" ? PENDING_UNSUBSCRIBE_KEY + "_staff" : PENDING_UNSUBSCRIBE_KEY;

async function pushClient(account: PushAccount) {
  if (account === "staff") {
    const { adminApiClient, getStoredAdminAccessToken } = await import("@/shared/api/adminClient");
    if (!getStoredAdminAccessToken()) throw new Error("Войдите в кабинет сотрудника");
    return adminApiClient;
  }
  await ensureAccessToken();
  return apiClient;
}

async function registrationFor(account: PushAccount) {
  const scope = scopeFor(account);
  const registration = await waitForPushOperation(navigator.serviceWorker.getRegistration(scope));
  // getRegistration may fall back to the root worker if the staff worker is absent.
  if (account === "staff" && registration?.scope !== new URL(scope, window.location.origin).href) return;
  return registration;
}

async function activeRegistration(reg: ServiceWorkerRegistration, account: PushAccount) {
  if (account === "customer") return waitForPushOperation(navigator.serviceWorker.ready);
  if (reg.active?.state === "activated") return reg;
  const worker = reg.installing ?? reg.waiting ?? reg.active;
  if (!worker) throw new Error("Не удалось включить уведомления для сотрудников");
  let onChange: () => void = () => {};
  try {
    return await waitForPushOperation(new Promise<ServiceWorkerRegistration>((resolve, reject) => {
      onChange = () => {
        if (worker.state === "activated") resolve(reg);
        if (worker.state === "redundant") reject(new Error("Обновите страницу и повторите подключение"));
      };
      worker.addEventListener("statechange", onChange);
      onChange();
    }));
  } finally {
    worker.removeEventListener("statechange", onChange);
  }
}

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

function getPendingUnsubscribeEndpoint(account: PushAccount): string | null {
  try {
    return pending[account] ?? localStorage.getItem(pendingKey(account));
  } catch {
    return pending[account];
  }
}

function setPendingUnsubscribeEndpoint(account: PushAccount, endpoint: string | null): void {
  pending[account] = endpoint;
  try {
    if (endpoint) localStorage.setItem(pendingKey(account), endpoint);
    else localStorage.removeItem(pendingKey(account));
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

export async function registerServiceWorker(account: PushAccount = "customer"): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }

  try {
    const registration = await navigator.serviceWorker.register("/sw.js", {
      scope: scopeFor(account),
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

export async function getPushSubscription(account: PushAccount = "customer"): Promise<PushSubscription | null> {
  if (!isPushSupported() || Notification.permission !== "granted") return null;
  try {
    const reg = await registrationFor(account);
    if (!reg) return null;
    return await waitForPushOperation(reg.pushManager.getSubscription());
  } catch {
    return null;
  }
}

export async function subscribeToPush(account: PushAccount = "customer"): Promise<{ success: boolean; error?: string }> {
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
    const client = await pushClient(account);

    const registration = await waitForPushOperation(registerServiceWorker(account));
    if (!registration) {
      throw new Error("Не удалось зарегистрировать Service Worker для push-уведомлений");
    }
    const reg = await activeRegistration(registration, account);
    let subscription = await waitForPushOperation(reg.pushManager.getSubscription());
    if (getPendingUnsubscribeEndpoint(account)) {
      if (subscription?.endpoint === getPendingUnsubscribeEndpoint(account)) {
        return { success: false, error: "Повторите отключение уведомлений на этом устройстве." };
      }
      setPendingUnsubscribeEndpoint(account, null);
    }

    if (!subscription) {
      // 1. Получаем публичный VAPID ключ с бэкенда
      const { public_key } = await client.get<{ public_key: string }>(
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
    await client.post("/api/notifications/push/subscribe", {
      endpoint: subscription.endpoint,
      keys: { p256dh: subJson.keys?.p256dh || "", auth: subJson.keys?.auth || "" },
      user_agent: navigator.userAgent,
    });
    const status = await client.get<{ enabled: boolean; is_subscribed: boolean }>(
      "/api/notifications/push/status",
      { endpoint: subscription.endpoint },
    );
    if (!status.enabled || !status.is_subscribed)
      throw new Error("Отправка уведомлений пока недоступна. Попробуйте позже.");

    window.dispatchEvent(new CustomEvent(account === "staff" ? "staff-push-changed" : "grocery-push-changed", { detail: { subscribed: true } }));
    return { success: true };
  } catch (error: unknown) {
    console.error("Push subscribe error:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Ошибка подключения уведомлений",
    };
  }
}

export async function unsubscribeFromPush(account: PushAccount = "customer"): Promise<boolean> {
  if (!isPushSupported()) return false;
  if (Notification.permission !== "granted") return true;
  try {
    const reg = await registrationFor(account);
    if (!reg) {
      setPendingUnsubscribeEndpoint(account, null);
      return true;
    }
    const subscription = await waitForPushOperation(reg.pushManager.getSubscription());
    if (subscription) {
      const endpoint = subscription.endpoint;
      if (account === "staff") {
        const client = await pushClient(account);
        await client.post("/api/notifications/push/unsubscribe", { endpoint });
      } else {
        const { getStoredAccessToken, getStoredRefreshToken } = await import("@/shared/ui/auth-guard");
        if (getStoredAccessToken() || getStoredRefreshToken())
          await apiClient.post("/api/notifications/push/unsubscribe", { endpoint });
      }

      setPendingUnsubscribeEndpoint(account, endpoint);
      const removed = await waitForPushOperation(subscription.unsubscribe());
      if (!removed && await waitForPushOperation(reg.pushManager.getSubscription())) return false;
    }
    setPendingUnsubscribeEndpoint(account, null);
    return true;
  } catch (error) {
    console.error("Unsubscribe error:", error);
    return false;
  } finally {
    window.dispatchEvent(new Event(account === "staff" ? "staff-push-changed" : "grocery-push-changed"));
  }
}

export async function isPushSubscribedForAccount(account: PushAccount = "customer"): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== "granted") return false;
  if (account === "customer") {
    const { getStoredAccessToken, getStoredRefreshToken } = await import("@/shared/ui/auth-guard");
    if (!getStoredAccessToken() && !getStoredRefreshToken()) return false;
  }
  const subscription = await getPushSubscription(account);
  if (!subscription) return false;
  if (getPendingUnsubscribeEndpoint(account) === subscription.endpoint) return true;
  const client = await pushClient(account);
  const status = await client.get<{ enabled: boolean; is_subscribed: boolean }>(
    "/api/notifications/push/status",
    { endpoint: subscription.endpoint },
  );
  return getPendingUnsubscribeEndpoint(account) === subscription.endpoint || (status.enabled && status.is_subscribed);
}
