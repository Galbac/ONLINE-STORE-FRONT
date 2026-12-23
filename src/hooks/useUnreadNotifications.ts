"use client";

import { useEffect, useState } from "react";
import { notificationApi } from "@/entities/notification";
import { getStoredAccessToken } from "@/shared/ui";

export const useUnreadNotifications = (): number => {
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    let active = true;
    let generation = 0;
    let loadingGeneration: number | null = null;
    let observedToken = getStoredAccessToken();

    const load = async () => {
      if (!active) return;
      const token = getStoredAccessToken();
      if (token !== observedToken) {
        observedToken = token;
        generation++;
        loadingGeneration = null;
        setUnreadCount(0);
      }
      if (!token) {
        setUnreadCount(0);
        return;
      }
      if (document.visibilityState === "hidden" || loadingGeneration === generation) return;
      const requestGeneration = generation;
      loadingGeneration = requestGeneration;
      try {
        const result = await notificationApi.getUnreadCount(token);
        if (active && requestGeneration === generation && token === getStoredAccessToken()) setUnreadCount(result.unread_count);
      } catch {
        if (active && requestGeneration === generation && token === getStoredAccessToken()) setUnreadCount(0);
      } finally {
        if (loadingGeneration === requestGeneration) loadingGeneration = null;
      }
    };

    const refresh = () => {
      generation++;
      loadingGeneration = null;
      void load();
    };
    const clear = () => {
      setUnreadCount(0);
      refresh();
    };
    void load();
    const timer = window.setInterval(() => { if (!document.documentElement?.dataset?.live) return load(); }, 30_000);
    window.addEventListener("focus", load);
    window.addEventListener("grocery-auth-changed", refresh);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("customer-notifications-read", clear);
    window.addEventListener("customer-notifications-changed", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
      window.removeEventListener("grocery-auth-changed", refresh);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("customer-notifications-read", clear);
      window.removeEventListener("customer-notifications-changed", refresh);
    };
  }, []);

  return unreadCount;
};
