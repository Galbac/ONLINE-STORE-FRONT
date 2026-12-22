"use client";

import { useEffect, useRef } from "react";

export function useListRequest(
  load: (signal: AbortSignal) => Promise<void>,
  hasInitialData: boolean,
  delay = 0,
  revision = 0,
) {
  // Strict Mode can run the initial effect twice for the same server result.
  const initialLoad = useRef(hasInitialData ? load : null);
  useEffect(() => {
    if (initialLoad.current === load && revision === 0) return;
    initialLoad.current = null;
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), delay);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [load, delay, revision]);
}
