"use client";

import { useEffect } from "react";
import { notificationApi } from "@/entities/notification";
import {
  NOTIFICATION_SOUND_CHANGED,
  getNotificationSoundState,
  enableNotificationSound,
  playNotificationSound,
} from "@/shared/lib/notification-sound";
import { getStoredAccessToken } from "@/shared/ui/auth-guard";

export const NotificationSoundMonitor = () => {
  useEffect(() => {
    let active = true;
    let generation = 0;
    let loadingGeneration: number | null = null;
    let token: string | null = null;
    let latestId: number | null = null;
    const isVisible = () => document.visibilityState !== "hidden";

    const load = async () => {
      const currentToken = getStoredAccessToken();
      if (currentToken !== token) {
        token = currentToken;
        latestId = null;
        generation++;
      }
      const sound = getNotificationSoundState();
      if (
        !active ||
        !token ||
        !sound.enabled ||
        !sound.ready ||
        !isVisible() ||
        loadingGeneration === generation
      )
        return;
      const requestGeneration = generation;
      const requestToken = token;
      loadingGeneration = requestGeneration;
      try {
        const result = await notificationApi.getList({ page: 1, limit: 1 }, requestToken);
        if (
          !active ||
          requestGeneration !== generation ||
          requestToken !== getStoredAccessToken() ||
          !isVisible()
        )
          return;
        const newest = result.items[0];
        if (newest) {
          if (latestId !== null && newest.id > latestId && !newest.is_read) playNotificationSound();
          latestId = Math.max(latestId ?? 0, newest.id);
        } else {
          latestId ??= 0;
        }
      } catch {
        // A background sound check must not interrupt the customer flow.
      } finally {
        if (loadingGeneration === requestGeneration) loadingGeneration = null;
      }
    };
    const reset = () => {
      generation++;
      latestId = null;
      void load();
    };
    const resumeSound = () => {
      const sound = getNotificationSoundState();
      if (getStoredAccessToken() && sound.enabled && !sound.ready)
        void enableNotificationSound(false);
    };
    void load();
    const interval = window.setInterval(() => { if (!document.documentElement?.dataset?.live) return load(); }, 30_000);
    window.addEventListener("grocery-auth-changed", reset);
    window.addEventListener(NOTIFICATION_SOUND_CHANGED, reset);
    window.addEventListener("storage", reset);
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", load);
    document.addEventListener("grocery-live:notifications", load);
    document.addEventListener("click", resumeSound);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("grocery-auth-changed", reset);
      window.removeEventListener(NOTIFICATION_SOUND_CHANGED, reset);
      window.removeEventListener("storage", reset);
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", load);
      document.removeEventListener("grocery-live:notifications", load);
      document.removeEventListener("click", resumeSound);
    };
  }, []);
  return null;
};
