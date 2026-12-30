"use client";

import { useEffect, useRef } from "react";
import { getVisitorId } from "@/shared/lib/visitor-id";
import { productApi } from "../api/productApi";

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
