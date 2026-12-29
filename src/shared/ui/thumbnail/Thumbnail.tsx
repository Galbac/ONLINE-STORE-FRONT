"use client";

import Image from "next/image";
import { useState, type ReactNode } from "react";

interface ThumbnailProps {
  src: string | null | undefined;
  size: number;
  children: ReactNode;
  fit?: "contain" | "cover";
  className?: string;
  unoptimized?: boolean;
}

export const Thumbnail = ({ src, size, children, fit = "cover", className = "", unoptimized = false }: ThumbnailProps) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = src?.trim();

  if (!url || url === failedUrl) return children;

  return (
    <Image
      alt=""
      className={["size-full", fit === "contain" ? "object-contain" : "object-cover", className].join(" ").trim()}
      unoptimized={unoptimized}
      width={size}
      height={size}
      src={url}
      onError={() => setFailedUrl(url)}
    />
  );
};
