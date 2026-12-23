"use client";

import { useEffect, useRef, useState } from "react";

export const useVisibleRefresh = (
  refresh: (signal: AbortSignal) => Promise<void>,
  enabled = true,
  intervalMs = 15_000,
  topic?: string,
) => {
  const latest = useRef(refresh);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    latest.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (!enabled) {
      setFailed(false);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let inFlight = false;
    let queued = false;

    const update = async () => {
      if (inFlight || signal.aborted || document.visibilityState === "hidden") return;
      inFlight = true;
      try {
        await latest.current(signal);
        if (!signal.aborted) setFailed(false);
      } catch {
        if (!signal.aborted) setFailed(true);
      } finally {
        inFlight = false;
        if (queued) {
          queued = false;
          void update();
        }
      }
    };

    const live = () => {
      if (inFlight) queued = true;
      else void update();
    };
    if (topic) document.addEventListener("grocery-live:" + topic, live);
    const interval = window.setInterval(() => {
      if (!topic || !document.documentElement?.dataset?.live) return update();
    }, intervalMs);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("online", update);
    return () => {
      controller.abort();
      if (topic) document.removeEventListener("grocery-live:" + topic, live);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("online", update);
    };
  }, [enabled, intervalMs, topic]);

  return failed;
};
