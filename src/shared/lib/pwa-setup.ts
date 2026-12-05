import { enableNotificationSound } from "./notification-sound";
import { isPushSupported } from "./push-notifications";

export const PWA_SETUP_CHANGED_EVENT = "grocery-pwa-setup-changed";
const SETUP_KEY = "grocery_pwa_setup_completed_v1";
const PUSH_OPT_IN_KEY = "grocery_pwa_push_opt_in";
let completed = false;
let pushOptIn = false;

export const isPwaSetupComplete = (): boolean => {
  try {
    const saved = localStorage.getItem(SETUP_KEY);
    if (saved !== null) completed = saved === "true";
  } catch {
    /* Session-only state. */
  }
  return completed;
};

export const completePwaSetup = (): void => {
  completed = true;
  try {
    localStorage.setItem(SETUP_KEY, "true");
  } catch {
    /* Session-only state. */
  }
};

export const hasPwaPushOptIn = (): boolean => {
  try {
    const saved = localStorage.getItem(PUSH_OPT_IN_KEY);
    if (saved !== null) pushOptIn = saved === "true";
  } catch {
    /* Session-only state. */
  }
  return pushOptIn;
};

export const setPwaPushOptIn = (value: boolean): void => {
  pushOptIn = value;
  try {
    localStorage.setItem(PUSH_OPT_IN_KEY, String(value));
  } catch {
    /* Session-only state. */
  }
};

export interface PwaSetupResult {
  notifications: NotificationPermission | "unsupported" | "error";
  sound: boolean;
}

const requestNotifications = async (): Promise<PwaSetupResult["notifications"]> => {
  if (!isPushSupported()) return "unsupported";
  try {
    return Notification.permission === "default"
      ? await Notification.requestPermission()
      : Notification.permission;
  } catch {
    return "error";
  }
};

export const configurePwaPermissions = async (): Promise<PwaSetupResult> => {
  // Both APIs must start during the same user gesture, before any await.
  const notifications = requestNotifications();
  const sound = enableNotificationSound();
  const result = await Promise.all([notifications, sound]);
  if (result[0] === "granted") {
    setPwaPushOptIn(true);
    window.dispatchEvent(new Event(PWA_SETUP_CHANGED_EVENT));
  }
  return { notifications: result[0], sound: result[1] };
};
