"use client";

import { useEffect } from "react";
import { adminNotificationApi } from "@/entities/admin-notification";
import { adminOrderApi } from "@/entities/admin-order";
import { getStoredAdminAccessToken } from "@/shared/api";
import {
  ADMIN_ORDER_SOUND_SETTINGS_CHANGED_EVENT,
  enableAdminOrderSound,
  getAdminOrderAudioState,
  playAdminOrderSound,
  stopAdminOrderSound,
  type AdminOrderSoundSettings,
} from "@/shared/lib/admin-order-sound";

const DEFAULT_SETTINGS: AdminOrderSoundSettings = { enabled: true, volume: 1 };

export const AdminOrderSoundMonitor = () => {
  useEffect(() => {
    let active = true;
    let isChecking = false;
    let latestOrderId: number | null = null;
    let observedToken = getStoredAdminAccessToken();
    let settingsGeneration = 0;
    let soundSettings = DEFAULT_SETTINGS;
    let soundSettingsLoadedAt = 0;
    let controller = new AbortController();
    const canPoll = () =>
      active && !controller.signal.aborted && document.visibilityState !== "hidden";

    const loadSoundSettings = async (token: string) => {
      if (!canPoll()) return;
      const generation = settingsGeneration;
      try {
        const settings = await adminNotificationApi.getSettings(token, controller.signal);
        if (
          active &&
          !controller.signal.aborted &&
          token === getStoredAdminAccessToken() &&
          generation === settingsGeneration
        ) {
          soundSettings = {
            enabled: settings.admin_order_sound_enabled,
            volume: settings.admin_order_sound_volume,
          };
        }
      } catch {
        // If settings cannot be loaded, keep the default alert enabled.
      } finally {
        if (generation === settingsGeneration) soundSettingsLoadedAt = Date.now();
      }
    };
    const initialToken = getStoredAdminAccessToken();
    const soundSettingsPromise = initialToken ? loadSoundSettings(initialToken) : Promise.resolve();

    const checkForNewOrders = async () => {
      if (!canPoll() || isChecking) return;
      isChecking = true;
      try {
        await soundSettingsPromise;
        if (!canPoll()) return;
        const token = getStoredAdminAccessToken();
        if (!token) return;
        if (token !== observedToken) {
          observedToken = token;
          latestOrderId = null;
          soundSettingsLoadedAt = 0;
        }
        if (Date.now() - soundSettingsLoadedAt >= 60_000) {
          await loadSoundSettings(token);
        }
        if (!canPoll()) return;
        const response = await adminOrderApi.getList(
          { page: "1", limit: "1" },
          token,
          controller.signal,
        );
        if (!canPoll() || token !== getStoredAdminAccessToken()) return;
        const newestOrderId = response.items[0]?.id ?? 0;
        if (latestOrderId !== null && newestOrderId > latestOrderId && !soundSettingsLoadedAt) {
          await loadSoundSettings(token);
          if (!canPoll() || token !== getStoredAdminAccessToken()) return;
        }

        if (
          latestOrderId !== null &&
          newestOrderId > latestOrderId &&
          soundSettings.enabled &&
          getAdminOrderAudioState().ready
        ) {
          void playAdminOrderSound(soundSettings.volume);
        }
        latestOrderId = Math.max(latestOrderId ?? 0, newestOrderId);
      } catch {
        // A failed background check should not interrupt admin work.
      } finally {
        isChecking = false;
      }
    };

    const invalidateSettings = () => {
      // This topic also covers push deliveries. Read once on the next order check.
      settingsGeneration++;
      soundSettingsLoadedAt = 0;
    };
    const handleSettingsChanged = (event: Event) => {
      const detail = (event as CustomEvent<AdminOrderSoundSettings>).detail;
      if (detail && typeof detail.enabled === "boolean" && Number.isFinite(detail.volume)) {
        settingsGeneration++;
        soundSettingsLoadedAt = Date.now();
        soundSettings = {
          enabled: detail.enabled,
          volume: Math.min(1, Math.max(0, detail.volume)),
        };
        stopAdminOrderSound();
      }
    };

    const resumeSound = () => {
      const audio = getAdminOrderAudioState();
      if (
        getStoredAdminAccessToken() &&
        soundSettings.enabled &&
        soundSettings.volume > 0 &&
        audio.volume > 0 &&
        !audio.ready
      ) {
        void enableAdminOrderSound(controller.signal);
      }
    };

    void checkForNewOrders();
    const handlePageHide = () => {
      controller.abort();
      stopAdminOrderSound();
    };
    const handlePageShow = () => {
      if (controller.signal.aborted) controller = new AbortController();
      void checkForNewOrders();
    };
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("beforeunload", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    const interval = window.setInterval(() => { if (!document.documentElement?.dataset?.live) return checkForNewOrders(); }, 15_000);
    window.addEventListener("focus", checkForNewOrders);
    document.addEventListener("visibilitychange", checkForNewOrders);
    document.addEventListener("grocery-live:staff-orders", checkForNewOrders);
    document.addEventListener("grocery-live:staff-settings", invalidateSettings);
    window.addEventListener(ADMIN_ORDER_SOUND_SETTINGS_CHANGED_EVENT, handleSettingsChanged);
    window.addEventListener("click", resumeSound);
    window.addEventListener("keydown", resumeSound);

    return () => {
      active = false;
      controller.abort();
      stopAdminOrderSound();
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("beforeunload", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
      window.clearInterval(interval);
      window.removeEventListener("focus", checkForNewOrders);
      document.removeEventListener("visibilitychange", checkForNewOrders);
      document.removeEventListener("grocery-live:staff-orders", checkForNewOrders);
      document.removeEventListener("grocery-live:staff-settings", invalidateSettings);
      window.removeEventListener(ADMIN_ORDER_SOUND_SETTINGS_CHANGED_EVENT, handleSettingsChanged);
      window.removeEventListener("click", resumeSound);
      window.removeEventListener("keydown", resumeSound);
    };
  }, []);

  return null;
};
