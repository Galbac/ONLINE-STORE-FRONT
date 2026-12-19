"use client";

import Image from "next/image";
import { useState, type ReactNode } from "react";

interface CategoryThumbnailProps {
  src: string | null | undefined;
  size: number;
  children: ReactNode;
}

export const CategoryThumbnail = ({ src, size, children }: CategoryThumbnailProps) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = src?.trim();

  if (!url || url === failedUrl) return children;

  return (
    <Image
      alt=""
      className="size-full object-cover"
      width={size}
      height={size}
      src={url}
      onError={() => setFailedUrl(url)}
    />
  );
};
