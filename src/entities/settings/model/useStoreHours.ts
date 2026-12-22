"use client";

import { useEffect, useState } from "react";
import { useStoreBranch } from "@/entities/delivery";
import { pointSchedule, resolveStoreHours, scheduleRefreshDelay } from "../lib/scheduleRefresh";
import { useDynamicStoreInfo } from "./StoreSettingsProvider";

export function useStoreHours() {
  const { settings } = useDynamicStoreInfo();
  const point = useStoreBranch(state => state.selectedStore);
  const schedule = pointSchedule(point);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!schedule) return;
    const refresh = () => setTick(value => value + 1);
    const timer = window.setTimeout(refresh, scheduleRefreshDelay(schedule));
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [schedule, tick]);

  return resolveStoreHours(point, settings);
}
