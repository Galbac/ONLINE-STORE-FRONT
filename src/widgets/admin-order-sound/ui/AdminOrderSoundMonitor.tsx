"use client";

import { useEffect } from "react";
import { adminNotificationApi } from "@/entities/admin-notification";
import { adminOrderApi } from "@/entities/admin-order";
import {
  ADMIN_ORDER_SOUND_SETTINGS_CHANGED_EVENT,
  playAdminOrderSound,
  type AdminOrderSoundSettings,
} from "@/shared/lib/admin-order-sound";
import { getStoredAdminAccessToken } from "@/shared/api";

const DEFAULT_SETTINGS: AdminOrderSoundSettings = { enabled: true, volume: 0.5 };

export const AdminOrderSoundMonitor = () => {
  useEffect(() => {
    let active = true;
    let isChecking = false;
    let initialized = false;
    let latestOrderId: number | null = null;
    let soundSettings = DEFAULT_SETTINGS;
    let soundSettingsLoadedAt = 0;
    let controller = new AbortController();
    const canPoll = () => active && !controller.signal.aborted && document.visibilityState !== "hidden";

    const loadSoundSettings = async (token: string) => {
      if (!canPoll()) return;
      try {
        const settings = await adminNotificationApi.getSettings(token, controller.signal);
        if (active) {
          soundSettings = {
            enabled: settings.admin_order_sound_enabled,
            volume: settings.admin_order_sound_volume,
          };
        }
      } catch {
        // If settings cannot be loaded, keep the default alert enabled.
      } finally {
        soundSettingsLoadedAt = Date.now();
      }
    };
    const initialToken = getStoredAdminAccessToken();
    const soundSettingsPromise = initialToken
      ? loadSoundSettings(initialToken)
      : Promise.resolve();

    const checkForNewOrders = async () => {
      if (!canPoll() || isChecking) return;
      isChecking = true;
      try {
        await soundSettingsPromise;
        if (!canPoll()) return;
        const token = getStoredAdminAccessToken();
        if (!token) return;
        if (Date.now() - soundSettingsLoadedAt >= 60_000) {
          await loadSoundSettings(token);
        }
        if (!canPoll()) return;
        const response = await adminOrderApi.getList({ page: "1", limit: "1" }, token, controller.signal);
        if (!active) return;
        const newestOrderId = response.items[0]?.id;
        if (newestOrderId === undefined) return;

        if (initialized && newestOrderId !== latestOrderId && soundSettings.enabled) {
          playAdminOrderSound(soundSettings.volume);
        }
        latestOrderId = newestOrderId;
        initialized = true;
      } catch {
        // A failed background check should not interrupt admin work.
      } finally {
        isChecking = false;
      }
    };

    const handleSettingsChanged = (event: Event) => {
      const detail = (event as CustomEvent<AdminOrderSoundSettings>).detail;
      if (detail && typeof detail.enabled === "boolean" && Number.isFinite(detail.volume)) {
        soundSettings = { enabled: detail.enabled, volume: Math.min(1, Math.max(0, detail.volume)) };
      }
    };

    void checkForNewOrders();
    const handlePageHide = () => controller.abort();
    const handlePageShow = () => {
      if (controller.signal.aborted) controller = new AbortController();
      void checkForNewOrders();
    };
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("beforeunload", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    const interval = window.setInterval(checkForNewOrders, 15_000);
    window.addEventListener("focus", checkForNewOrders);
    document.addEventListener("visibilitychange", checkForNewOrders);
    window.addEventListener(ADMIN_ORDER_SOUND_SETTINGS_CHANGED_EVENT, handleSettingsChanged);

    return () => {
      active = false;
      controller.abort();
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("beforeunload", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
      window.clearInterval(interval);
      window.removeEventListener("focus", checkForNewOrders);
      document.removeEventListener("visibilitychange", checkForNewOrders);
      window.removeEventListener(ADMIN_ORDER_SOUND_SETTINGS_CHANGED_EVENT, handleSettingsChanged);
    };
  }, []);

  return null;
};
