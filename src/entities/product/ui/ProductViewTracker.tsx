"use client";

import { useEffect, useRef } from "react";
import { safeLocalStorage } from "@/shared/lib/safe-storage";
import { productApi } from "../api/productApi";

const visitorKey = "grocery_product_visitor";
let temporaryId: string | undefined;

function getVisitorId() {
  const saved = safeLocalStorage.getItem(visitorKey);
  if (saved && /^[0-9a-f]{32}$/.test(saved)) return saved;
  temporaryId ??= Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  safeLocalStorage.setItem(visitorKey, temporaryId);
  return temporaryId;
}

export function ProductViewTracker({ productId }: { productId: number }) {
  const recorded = useRef<number | null>(null);
  useEffect(() => {
    // React Strict Mode can run the same mount effect twice.
    if (recorded.current === productId) return;
    recorded.current = productId;
    void productApi.trackView(productId, getVisitorId()).catch(() => {});
  }, [productId]);
  return null;
}
