"use client";

import { ImagePlus, LoaderCircle, X } from "lucide-react";
import { useRef, useState } from "react";
import { PhotoViewer } from "./FeedbackPhoto";

export const photoLimit = 3;
const allowed = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];

async function preparePhoto(file: File) {
  if (!file.size || file.size > 20 * 1024 * 1024 || !allowed.includes(file.type)) {
    throw new Error("Выберите фото JPG, PNG, WebP или HEIC до 20 МБ.");
  }
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error("Не удалось открыть фото. Выберите другой снимок.");
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Не удалось подготовить фото.");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let url = canvas.toDataURL("image/webp", 0.88);
    // Safari may return PNG when the requested encoder is unavailable.
    if (!url.startsWith("data:image/webp;")) {
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      url = canvas.toDataURL("image/jpeg", 0.88);
    }
    if (url.length < 32 || url.length > 6990508 + url.indexOf(",") + 1) {
      throw new Error("После сжатия фото должно занимать до 5 МБ. Выберите другой снимок.");
    }
    const encoded = url.slice(url.indexOf(",") + 1);
    const size = (encoded.length * 3) / 4 - (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0);
    return { id: crypto.randomUUID(), url, name: file.name, size };
  } finally {
    bitmap.close();
  }
}

type Photo = Awaited<ReturnType<typeof preparePhoto>>;

export function useReplyPhotos() {
  const [items, setItems] = useState<Photo[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const last = useRef<{ key: string; id: string } | undefined>(undefined);

  function clear() {
    generation.current++;
    last.current = undefined;
    setItems([]);
    setError("");
    setBusy(false);
  }

  async function add(files: File[]) {
    if (busy || !files.length) return;
    if (items.length + files.length > photoLimit) {
      setError("Можно прикрепить до трёх фотографий к сообщению.");
      return;
    }
    const attempt = ++generation.current;
    setBusy(true);
    setError("");
    try {
      const added = [];
      for (const file of files) {
        added.push(await preparePhoto(file));
        if (generation.current !== attempt) return;
      }
      setItems([...items, ...added]);
    } catch (e) {
      if (generation.current === attempt) setError(e instanceof Error ? e.message : "Не удалось подготовить фото.");
    } finally {
      if (generation.current === attempt) setBusy(false);
    }
  }

  function remove(id: string) {
    setItems(current => current.filter(item => item.id !== id));
    setError("");
  }

  function attachments() {
    return items.map(({ url }, i) => {
      const type = url.startsWith("data:image/webp;") ? "webp" : "jpeg";
      return { filename: `photo-${i + 1}.${type}`, mime_type: `image/${type}`, content_base64: url.slice(url.indexOf(",") + 1) };
    });
  }

  function payload(text: string, email = false) {
    const message = text.trim();
    const key = JSON.stringify([message, email, ...items.map(item => item.id)]);
    if (last.current?.key !== key) last.current = { key, id: crypto.randomUUID() };
    return {
      message,
      client_message_id: last.current.id,
      attachments: attachments(),
    };
  }

  return { items, add, remove, clear, payload, attachments, busy, error, accept: allowed.join(","), attached: items.length > 0 };
}

export function ReplyPhotos({ photos, disabled }: { photos: ReturnType<typeof useReplyPhotos>; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<number | null>(null);
  const locked = photos.busy || disabled;
  return <div className="min-w-0 space-y-2">
    <input hidden type="file" ref={input} accept={photos.accept} multiple disabled={locked}
      aria-label="Фотографии к сообщению" onChange={event => {
        const files = Array.from(event.target.files ?? []);
        event.target.value = "";
        void photos.add(files);
      }} />
    <div className="flex flex-wrap items-center gap-2">
      {photos.items.map((item, index) => (
        <div key={item.id} className="relative">
          <button type="button" aria-label={`Посмотреть фото ${index + 1}`} aria-haspopup="dialog"
            className="block overflow-hidden rounded-xl bg-slate-100" onClick={() => setView(index)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item.url} alt="" className="size-[72px] object-cover sm:size-20" />
          </button>
          <button className="absolute -right-2 -top-2 grid size-10 place-items-center disabled:opacity-60"
            type="button" aria-label={`Убрать фото ${index + 1}`} disabled={locked} onClick={() => photos.remove(item.id)}>
            <X className="size-6 rounded-full bg-black/70 p-1 text-white ring-1 ring-white/70" aria-hidden />
          </button>
        </div>
      ))}
      {photos.items.length < photoLimit && <button onClick={() => input.current?.click()} type="button" disabled={locked}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-50 px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60">
        {photos.busy ? <LoaderCircle className="animate-spin" aria-hidden size={19} /> : <ImagePlus size={19} aria-hidden />}
        {photos.busy ? "Сжимаем…" : photos.attached ? "Ещё фото" : "Прикрепить фото"}
      </button>}
    </div>
    {photos.error && <p role="alert" className="text-sm text-rose-700">{photos.error}</p>}
    {view !== null && photos.items.length > 0 && <PhotoViewer start={view} photos={photos.items} onClose={() => setView(null)} />}
  </div>;
}
