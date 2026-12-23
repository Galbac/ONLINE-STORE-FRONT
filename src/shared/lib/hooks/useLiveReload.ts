"use client";

import { useEffect, useRef } from "react";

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
