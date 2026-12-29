"use client";

import { useEffect, useRef, useState } from "react";

// One callback per batch, even when an order changes stock and loyalty together.
export function useLiveReload(topics: string, reload: () => void) {
  const latest = useRef(reload);
  useEffect(() => { latest.current = reload; }, [reload]);
  useEffect(() => {
    const names = topics.split(" ");
    const update = (event: Event) => {
      const changed = (event as CustomEvent<Set<string>>).detail;
      if (names.some(name => changed.has(name))) latest.current();
    };
    document.addEventListener("grocery-live", update);
    return () => document.removeEventListener("grocery-live", update);
  }, [topics]);
}

// Use the API only if the server-rendered list hasn't been replaced after a live update.
export function useLiveFallback<T>(topics: string, initial: T, load: (signal: AbortSignal) => Promise<T>) {
  const [fallback, setFallback] = useState<{ base: T; value: T } | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), [initial]);
  useLiveReload(topics, () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const value = await load(signal);
        if (!signal.aborted) setFallback({ base: initial, value });
      } catch {
        // Keep the last successful list while offline.
      }
    }, 1000);
    signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
  });
  return fallback && fallback.base === initial ? fallback.value : initial;
}
