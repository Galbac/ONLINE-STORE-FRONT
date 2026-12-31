import { ArrowUpRight, Smartphone } from "lucide-react";
import { headers } from "next/headers";
import { isMobileUserAgent } from "@/shared/lib/device/isMobileUserAgent";

export async function OpenProductInApp({ path }: { path: string | undefined }) {
  const slug = path?.match(/^\/product\/([a-zA-Z0-9_-]+)\/?(?:[?#].*)?$/)?.[1];
  if (!slug || !isMobileUserAgent((await headers()).get("user-agent") ?? "")) return null;

  return (
    <a
      href={`pobeda://store/product/${slug}`}
      className="mx-auto mb-3 flex min-h-12 max-w-md items-center justify-center gap-2 rounded-2xl bg-emerald-700 px-3 py-3 text-sm font-bold text-white active:bg-emerald-800"
    >
      <Smartphone size={18} aria-hidden />
      Открыть в приложении
      <ArrowUpRight size={18} aria-hidden />
    </a>
  );
}
