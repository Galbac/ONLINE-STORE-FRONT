import { ArrowRight } from "lucide-react";
import { FilePreview } from "@/shared/ui/catalog-fields";
import { BannerImage } from "./BannerImage";

export interface BannerItem {
  id: number;
  title: string;
  subtitle?: string | null;
  button_text?: string | null;
  badge?: string | null;
  link?: string | null;
  bg_color?: string;
  image_url?: string | null;
}

function bannerTextColor(color = "#059669") {
  if (!/^#[a-f0-9]{6}$/i.test(color)) return "white";
  const rgb = parseInt(color.slice(1), 16);
  const brightness = (rgb >> 16) * 299 + ((rgb >> 8) & 255) * 587 + (rgb & 255) * 114;
  return brightness > 145000 ? "#0f172a" : "white";
}

const picture = "aspect-square h-auto w-1/3 max-w-40 shrink-0 rounded-xl object-contain";

export function BannerCover({ banner: b, file }: { banner: BannerItem; file?: File | null }) {
  return (
    <div
      className="flex w-full min-w-0 items-center gap-3 overflow-hidden rounded-3xl p-5 sm:p-6"
      style={{ backgroundColor: b.bg_color || "#059669", color: bannerTextColor(b.bg_color) }}
    >
      <div className="flex min-w-0 flex-1 flex-col items-start self-stretch [overflow-wrap:anywhere]">
        {b.badge && (
          <span className="max-w-full rounded-full bg-white/20 px-3 py-1 text-xs font-bold">
            {b.badge}
          </span>
        )}
        <h3 className="mt-3 text-xl leading-tight font-extrabold">{b.title}</h3>
        {b.subtitle && <p className="mt-1 text-sm">{b.subtitle}</p>}
        <span className="mt-auto inline-flex max-w-full items-center gap-1.5 pt-4 text-xs font-bold transition-transform group-hover:translate-x-1">
          {b.button_text || "Смотреть акцию"} <ArrowRight size={14} className="shrink-0" />
        </span>
      </div>
      {file ? <FilePreview file={file} className={picture} /> : <BannerImage src={b.image_url} className={picture} />}
    </div>
  );
}
