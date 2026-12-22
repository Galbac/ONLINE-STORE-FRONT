"use client";

import Image from "next/image";
import { useState, type ReactNode } from "react";

interface ThumbnailProps {
  src: string | null | undefined;
  size: number;
  children: ReactNode;
  fit?: "contain" | "cover";
}

export const Thumbnail = ({ src, size, children, fit = "cover" }: ThumbnailProps) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = src?.trim();

  if (!url || url === failedUrl) return children;

  return (
    <Image
      alt=""
      className={fit === "contain" ? "size-full object-contain" : "size-full object-cover"}
      width={size}
      height={size}
      src={url}
      onError={() => setFailedUrl(url)}
    />
  );
};
