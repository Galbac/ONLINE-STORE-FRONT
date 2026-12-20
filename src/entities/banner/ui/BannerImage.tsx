"use client";

import Image from "next/image";
import { useState } from "react";

interface BannerImageProps {
  src?: string | null | undefined;
  className: string;
}

export function BannerImage({ src, className }: BannerImageProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = src?.trim();
  if (!url || url === failedUrl || !/^(?:\/(?!\/)|https?:\/\/)/i.test(url)) return null;

  return (
    <Image
      alt=""
      className={className}
      width={320}
      height={320}
      src={url}
      unoptimized
      onError={() => setFailedUrl(url)}
    />
  );
}
