import { createJSONStorage } from "zustand/middleware";

// Browsers can expose Storage but reject individual operations, e.g. when full.
const browserStorage = (name: "localStorage" | "sessionStorage") => ({
  getItem(key: string): string | null {
    try {
      return typeof window === "undefined" ? null : window[name]?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    try {
      if (typeof window !== "undefined") window[name]?.setItem(key, value);
    } catch {
      // The current page can continue without persisting the value.
    }
  },
  removeItem(key: string): void {
    try {
      if (typeof window !== "undefined") window[name]?.removeItem(key);
    } catch {
      // Storage access may have been revoked since the previous read.
    }
  },
});

export const safeLocalStorage = browserStorage("localStorage");
export const safeSessionStorage = browserStorage("sessionStorage");
export const getSafeLocalStorage = () => safeLocalStorage;
export const safeJsonStorage = <T>() => createJSONStorage<T>(getSafeLocalStorage);
