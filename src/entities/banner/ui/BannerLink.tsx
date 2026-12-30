"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { apiClient, API_ENDPOINTS } from "@/shared/api";
import { getVisitorId } from "@/shared/lib/visitor-id";

export function BannerLink({ id, href, children }: { id: number; href: string; children: ReactNode }) {
  const track = async () => {
    await apiClient.post(
      API_ENDPOINTS.BANNER.CLICK(id),
      { placement: "web", visitor_id: getVisitorId() },
      undefined, undefined, { keepalive: true },
    );
  };
  const onClick = () => { void track().catch(() => {}); };
  return (
    <Link
      href={href}
      onClick={onClick}
      onAuxClick={event => { if (event.button === 1) onClick(); }}
      className="group flex min-w-0 rounded-3xl shadow-md transition-all duration-300 hover:scale-[1.02] hover:shadow-xl"
    >
      {children}
    </Link>
  );
}
