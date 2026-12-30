"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Download, ImageIcon, LoaderCircle, X, ZoomIn, ZoomOut } from "lucide-react";

import { API_ENDPOINTS, ensureAccessToken, getStoredAdminAccessToken } from "@/shared/api";
import { useModalFocus } from "@/shared/lib/useModalFocus";

export interface FeedbackAttachmentInfo {
  id: number;
  filename: string;
  mime_type: string;
  size: number;
}

type Scope = "admin" | "profile";
type Photo = { url: string; scope: Scope; filename: string; preview: string | undefined } | { url: string; scope?: never; filename?: never; preview?: never };

function usePhoto(photo: Photo, visible: boolean, preview = false) {
  const { url, scope } = photo;
  const [result, setResult] = useState<{ src?: string; failed?: boolean }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!visible || !scope) return;
    const controller = new AbortController();
    const { signal } = controller;
    let src: string | undefined;
    async function load() {
      const token = scope === "admin" ? getStoredAdminAccessToken() : await ensureAccessToken();
      if (!token) throw new Error();
      const response = await fetch(url + (preview ? "?preview=true" : ""), {
        signal, cache: "no-store", headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "image/webp") throw new Error();
      const blob = await response.blob();
      if (signal.aborted) return;
      src = URL.createObjectURL(blob);
      setResult({ src });
    }
    load().catch(() => { if (!signal.aborted) setResult({ failed: true }); });
    return () => {
      controller.abort();
      if (src) URL.revokeObjectURL(src);
    };
  }, [visible, scope, url, preview, attempt]);
  return {
    src: scope ? result.src : url, failed: result.failed,
    fail: () => setResult({ failed: true }),
    retry: () => { setResult({}); setAttempt(n => n + 1); },
  };
}

function Thumbnail({ photo, index, open, remember }: {
  photo: Photo; index: number; open: () => void; remember: (url: string, src?: string) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  const { src, failed, fail } = usePhoto(photo, visible, true);
  useEffect(() => {
    if (!src || failed) return;
    remember(photo.url, src);
    return () => remember(photo.url);
  }, [photo.url, src, failed, remember]);
  useEffect(() => {
    if (!button.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "160px" });
    observer.observe(button.current);
    return () => observer.disconnect();
  }, []);
  return <button type="button" aria-haspopup="dialog" aria-label={`Открыть фото ${index + 1}`} onClick={open} ref={button}
    className="group relative grid size-full min-h-0 min-w-0 place-items-center overflow-hidden bg-slate-200 text-slate-600 outline-offset-[-3px] first:row-span-2">
    {src && !failed ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img alt="" src={src} onError={fail} className="absolute inset-0 size-full object-cover motion-safe:transition-transform group-hover:scale-105" />
    ) : failed ? <span className="text-xs font-medium">Открыть фото</span> : <ImageIcon size={22} aria-hidden />}
  </button>;
}

export function FeedbackPhotos({ feedbackId, attachments, scope }: {
  feedbackId: number; attachments: FeedbackAttachmentInfo[] | undefined; scope: Scope;
}) {
  const [index, setIndex] = useState<number | null>(null);
  const [previews, setPreviews] = useState<Record<string, string | undefined>>({});
  const remember = useCallback((url: string, src?: string) => {
    setPreviews(previous => ({ ...previous, [url]: src }));
  }, []);
  const [visibility, setVisibility] = useState<"initial" | "shown" | "hidden">("initial");
  if (!attachments?.length) return null;
  const photos = attachments.map(item => {
    const url = API_ENDPOINTS.FEEDBACK.ATTACHMENT(scope, feedbackId, item.id);
    return { url, scope, filename: item.filename, preview: previews[url] };
  });
  const layout = photos.length === 3 ? "aspect-[7/5] grid-cols-2 grid-rows-2" :
    photos.length === 2 ? "aspect-[9/5] grid-cols-2 [&>button]:row-span-2" : "aspect-[7/5] grid-cols-1";
  return <div className="mt-2 min-w-0" role="group" aria-label={`Фотографии обращения ${feedbackId}`}>
    {visibility !== "hidden" && <div className={`grid w-full max-w-sm gap-1 overflow-hidden rounded-xl ${layout}`}>
      {photos.map((photo, i) => <Thumbnail key={photo.url} photo={photo} index={i} remember={remember}
        open={() => { setVisibility("shown"); setIndex(i); }} />)}
    </div>}
    {visibility !== "initial" &&
      <button type="button" className="inline-flex min-h-11 items-center text-sm font-medium text-slate-600 hover:underline"
        onClick={() => setVisibility(visibility === "hidden" ? "shown" : "hidden")}>
        {visibility === "hidden" ? "Показать фото" : "Скрыть фото"}
      </button>}
    {index !== null && <PhotoViewer start={index} photos={photos} onClose={() => setIndex(null)} />}
  </div>;
}

const control = "grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-black/60 text-white hover:bg-white/20 focus-visible:outline-white";
type Point = { x: number; y: number };
const initial = { x: 0, y: 0, scale: 1 };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function Slide({ photo, index, move, close }: { photo: Photo; index: number; move: (step: number) => void; close: () => void }) {
  const { src, failed, fail, retry } = usePhoto(photo, true);
  const displayed = src ?? photo.preview;
  const stage = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(initial);
  const points = useRef(new Map<number, Point>());
  const start = useRef<Point | null>(null);
  const background = useRef(false);
  const pinch = useRef(0);

  function transform(scale: number, x: number, y: number) {
    const box = stage.current;
    if (!box) return;
    scale = Math.min(5, Math.max(1, scale));
    const dx = box.clientWidth * (scale - 1) / 2;
    const dy = box.clientHeight * (scale - 1) / 2;
    setZoom({ scale, x: Math.max(-dx, Math.min(dx, x)), y: Math.max(-dy, Math.min(dy, y)) });
  }
  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || failed || !displayed) return;
    const target = event.target;
    background.current = target === stage.current;
    if (target instanceof HTMLImageElement && target.naturalWidth && zoom.scale === 1) {
      const box = target.getBoundingClientRect();
      const ratio = Math.min(box.width / target.naturalWidth, box.height / target.naturalHeight);
      background.current = Math.abs(event.clientX - box.left - box.width / 2) > target.naturalWidth * ratio / 2 ||
        Math.abs(event.clientY - box.top - box.height / 2) > target.naturalHeight * ratio / 2;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = { x: event.clientX, y: event.clientY };
    points.current.set(event.pointerId, point);
    const [a, b] = points.current.values();
    start.current = b ? null : point;
    if (a && b) pinch.current = distance(a, b) / zoom.scale;
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const before = points.current.get(event.pointerId);
    if (!before) return;
    const now = { x: event.clientX, y: event.clientY };
    points.current.set(event.pointerId, now);
    const [a, b] = points.current.values();
    if (a && b && pinch.current) transform(distance(a, b) / pinch.current, zoom.x, zoom.y);
    else if (zoom.scale > 1) transform(zoom.scale, zoom.x + now.x - before.x, zoom.y + now.y - before.y);
  }
  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    if (!points.current.delete(event.pointerId) || !start.current || zoom.scale > 1) return;
    const dx = event.clientX - start.current.x;
    const dy = event.clientY - start.current.y;
    start.current = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? -1 : 1);
    else if (Math.abs(dy) > 90 && Math.abs(dy) > Math.abs(dx)) close();
    else if (background.current && Math.abs(dx) + Math.abs(dy) < 8) close();
  }

  return <>
    <div className="absolute inset-0 flex touch-none select-none items-center justify-center overflow-hidden"
      ref={stage} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp}
      onPointerCancel={event => { points.current.delete(event.pointerId); start.current = null; }}
      onDoubleClick={event => {
        if (!displayed || failed) return;
        if (zoom.scale > 1) setZoom(initial);
        else transform(2.5, (event.currentTarget.clientWidth / 2 - event.clientX) * 1.5,
          (event.currentTarget.clientHeight / 2 - event.clientY) * 1.5);
      }}>
      {failed ? <div role="alert" className="space-y-3 text-center text-white">
        <p>Не удалось загрузить фото</p>
        <button type="button" className="min-h-11 rounded-xl bg-white px-5 font-semibold text-slate-900" onClick={retry}>Повторить</button>
      </div> : displayed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={displayed} alt={`Фото ${index + 1}`} onError={src ? fail : undefined} aria-busy={!src} draggable={false}
          className={`h-full w-full object-contain ${zoom.scale === 1 ? "cursor-zoom-in" : "cursor-move"}`}
          style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` }} />
      ) : <span role="status"><LoaderCircle size={28} className="animate-spin" aria-hidden /><span className="sr-only">Загружаем фото</span></span>}
    </div>
    {src && !failed && <div className="absolute inset-x-0 bottom-[max(12px,env(safe-area-inset-bottom))] mx-auto flex w-fit gap-2">
      <button className={control} type="button" aria-label={zoom.scale === 1 ? "Увеличить фото" : "Вернуть исходный размер"}
        onClick={() => setZoom(zoom.scale === 1 ? { ...initial, scale: 2.5 } : initial)}>
        {zoom.scale === 1 ? <ZoomIn aria-hidden size={21} /> : <ZoomOut aria-hidden size={21} />}
      </button>
      {photo.filename && <a href={src} download={photo.filename} aria-label="Скачать фото" className={control}>
        <Download size={20} aria-hidden />
      </a>}
    </div>}
  </>;
}

export function PhotoViewer({ start, photos, onClose }: { start: number; photos: Photo[]; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const dialog = useModalFocus<HTMLDivElement>(true, onClose);
  const photo = photos[index];
  if (!photo) return null;
  const move = (step: number) => setIndex(i => Math.min(photos.length - 1, Math.max(0, i + step)));
  return createPortal(
    <div ref={dialog} role="dialog" aria-modal="true" aria-label={`Просмотр фотографии ${index + 1}`}
      className="fixed inset-0 z-[9999] isolate overflow-hidden bg-black text-white"
      onKeyDown={event => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          move(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}>
      <div className="pointer-events-none absolute inset-x-0 top-[max(12px,env(safe-area-inset-top))] z-10 flex h-11 items-center justify-center">
        <span className="rounded-full bg-black/60 px-3 py-1.5 text-sm font-semibold" aria-live="polite">{index + 1} из {photos.length}</span>
        <button type="button" aria-label="Закрыть фотографию" onClick={onClose} className={`${control} pointer-events-auto absolute right-3`}>
          <X aria-hidden size={22} />
        </button>
      </div>
      <Slide key={photo.url} photo={photo} index={index} move={move} close={onClose} />
      {index > 0 && <button type="button" aria-label="Предыдущее фото" onClick={() => move(-1)}
        className={`${control} absolute left-2 top-1/2 -translate-y-1/2`}><ChevronLeft aria-hidden /></button>}
      {index < photos.length - 1 && <button type="button" aria-label="Следующее фото" onClick={() => move(1)}
        className={`${control} absolute right-2 top-1/2 -translate-y-1/2`}><ChevronRight aria-hidden /></button>}
    </div>, document.body,
  );
}
