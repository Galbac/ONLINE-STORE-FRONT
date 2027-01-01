"use client";

import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { Pagination, useListPagination, useListRequest } from "@/shared/ui/pagination";
import { guardNavigation } from "@/shared/lib/useUnsavedChanges";

import { useFormChanges, saveInTransition } from "@/shared/lib/useFormChanges";
import { confirmAction } from "@/shared/ui/action-dialog";
import { useCallback, useEffect, useState, useTransition } from "react";
import { CalendarClock, Edit, Film, ImagePlus, Images, Link2, Megaphone, Plus, RefreshCw, RotateCcw, Search, Trash2, Video, X } from "lucide-react";
import { adminUploadApi, MediaPicker } from "@/entities/admin-upload";
import { deliveryApi, type PickupPointResponse } from "@/entities/delivery";
import { BannerCover, BannerImage } from "@/entities/banner";
import { FilePreview } from "@/shared/ui/catalog-fields";
import { AdminApiError, adminApiClient, getStoredAdminAccessToken, getAdminErrorMessage } from "@/shared/api";
import { AdminSection } from "@/shared/ui/AdminSection";
import { Button } from "@/shared/ui";

const placements = [
  ["web_enabled", "Сайт"],
  ["hero_enabled", "Приложение · верхний баннер"],
  ["stories_enabled", "Приложение · истории"],
  ["feed_enabled", "Приложение · карточка в ленте"],
] as const;
const defaults = { web_enabled: true, hero_enabled: true, stories_enabled: true, feed_enabled: false };
const moscow = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

function localTime(value?: string | null) {
  return value ? moscow.format(new Date(value)).replace(" ", "T") : "";
}

function timestamp(value: string) {
  return value ? new Date(value + "+03:00").toISOString() : null;
}

interface Frame {
  image_url?: string | null;
  video_url?: string | null;
  title?: string | null;
  subtitle?: string | null;
  button_text?: string | null;
  link?: string | null;
  duration_seconds?: number | null;
}

type DraftFrame = Frame & { file?: File };

function FramePreview({ frame }: { frame: DraftFrame }) {
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (!frame.file) return;
    const url = URL.createObjectURL(frame.file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [frame.file]);
  const video = frame.file ? frame.file.type === "video/mp4" : !!frame.video_url;
  const src = frame.file ? preview : frame.video_url || frame.image_url;
  const style = "aspect-[9/16] w-24 rounded-xl bg-slate-100 object-cover";
  if (!src) return null;
  if (video) return frame.file || validStoryVideo(src)
    ? <video controls playsInline muted preload="metadata" src={src} className={style} /> : null;
  return frame.file ? <FilePreview file={frame.file} /> : <BannerImage src={src} className={style} />;
}

function validateFrameFile(file: File) {
  if (file.type === "video/mp4" && file.name.toLowerCase().endsWith(".mp4")) {
    return file.size > 0 && file.size <= 20 * 1024 * 1024;
  }
  return ["image/jpeg", "image/png", "image/webp"].includes(file.type)
    && file.size > 0 && file.size <= 5 * 1024 * 1024;
}

interface BannerItem extends Partial<typeof defaults> {
  store_id?: number | null;
  store_title?: string | null;
  updated_date?: string | null;
  push_title?: string | null;
  push_body?: string | null;
  push_sent?: boolean;
  clicks?: Record<string, number> | null;
  story_frames?: Frame[];
  advertiser?: string | null;
  erid?: string | null;
  id: number;
  title: string;
  subtitle?: string | null;
  story_video_url?: string | null;
  mobile_image_url?: string | null;
  button_text?: string | null;
  badge?: string | null;
  link?: string | null;
  image_url?: string | null;
  bg_color: string;
  sort_order: number;
  is_active: boolean;
  starts_at?: string | null;
  ends_at?: string | null;
}

export interface BannerList {
  items: BannerItem[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

const filterClass = "border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm font-normal outline-none";

function validStoryVideo(url: string) {
  if (!url || /[\s\\]/.test(url)) return false;
  try {
    const parsed = new URL(url, "https://local.invalid");
    return !parsed.username && !parsed.password &&
      (/^https:\/\//i.test(url) || (url.startsWith("/media/") && parsed.pathname.startsWith("/media/"))) &&
      parsed.pathname.toLowerCase().endsWith(".mp4");
  } catch {
    return false;
  }
}

function booleanFilter(value: string | null) {
  return value === "true" || value === "false" ? value : "";
}

export default function AdminBannersView({ initialData }: { initialData: BannerList | null }) {
  const { page, setPage, limit, changeLimit, searchParams } = useListPagination();
  const [result, setResult] = useState<BannerList | null>(initialData);
  const [isLoading, setIsLoading] = useState(!initialData);
  const [query, setQuery] = useState(searchParams.get("q")?.slice(0, 255) ?? "");
  const activity = booleanFilter(searchParams.get("is_active"));
  const hasImage = booleanFilter(searchParams.get("has_image"));
  const filtered = !!(query || activity || hasImage);

  function changeFilters(filters: { q?: string; is_active?: string; has_image?: string }) {
    if (filters.q !== undefined) setQuery(filters.q);
    setPage(1, filters);
  }

  const [showCreate, setShowCreate] = useState(false);
  const [storeId, setStoreId] = useState<number | null>(null);
  const [stores, setStores] = useState<PickupPointResponse[]>([]);
  const [storesError, setStoresError] = useState(false);
  const [storesRevision, setStoresRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    deliveryApi.getAllPickupPoints({ only_active: true }, controller.signal)
      .then(data => {
        if (!controller.signal.aborted) {
          setStores(data.items);
          setStoresError(false);
        }
      })
      .catch(() => { if (!controller.signal.aborted) setStoresError(true); });
    return () => controller.abort();
  }, [storesRevision]);
  const storeLabels = new Map(stores.map(store => [
    store.id, [...new Set([store.name, store.city, store.address].filter(Boolean))].join(", "),
  ]));
  const storeLabel = (id?: number | null) => id == null ? "Все магазины" : storeLabels.get(id) ?? `Магазин №${id}`;
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [mobileImage, setMobileImage] = useState("");
  const [buttonText, setButtonText] = useState("");
  const [badge, setBadge] = useState("");
  const [link, setLink] = useState("/catalog");
  const [bgColor, setBgColor] = useState("#B40533");
  const [sortOrder, setSortOrder] = useState(0);
  const [imageUrl, setImageUrl] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [validationAttempt, setValidationAttempt] = useState(0);

  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [channels, setChannels] = useState(defaults);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [selectedMobile, setSelectedMobile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState("");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreview, setVideoPreview] = useState("");
  useEffect(() => {
    if (!videoFile) return;
    const url = URL.createObjectURL(videoFile);
    setVideoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [videoFile]);
  const [frames, setFrames] = useState<DraftFrame[]>([]);
  const [advertiser, setAdvertiser] = useState("");
  const [erid, setErid] = useState("");
  const [pushTitle, setPushTitle] = useState("");
  const [pushBody, setPushBody] = useState("");
  const [pushSent, setPushSent] = useState(false);
  const [hadPush, setHadPush] = useState(false);
  const [version, setVersion] = useState<string | null | undefined>(undefined);
  const [conflict, setConflict] = useState(false);
  const editorKey = `${editingId ?? "new"}:${version}`;
  const hasPush = Boolean(pushTitle.trim() || pushBody.trim());
  const hasPendingUpload = !!selectedImage || !!selectedMobile || !!videoFile || frames.some(frame => !!frame.file);
  const changes = useFormChanges(showCreate ? editorKey : null, hasPendingUpload);

  function changeFrames(next: DraftFrame[]) {
    setFrames(next);
    changes.bindings.onChange();
  }

  function moveFrame(index: number, by: number) {
    const next = [...frames];
    const [frame] = next.splice(index, 1);
    if (!frame) return;
    next.splice(index + by, 0, frame);
    changeFrames(next);
  }

  const resetForm = () => {
    setVersion(undefined);
    setConflict(false);
    setValidationAttempt(0);
    setFrames([]); setAdvertiser(""); setErid("");
    setStoreId(null);
    setChannels(defaults);
    setStart(""); setEnd("");
    setSelectedImage(null);
    setSelectedMobile(null);
    setVideoFile(null); setVideoUrl("");
    setMobileImage(""); setButtonText("");
    setPushTitle(""); setPushBody(""); setPushSent(false); setHadPush(false);
    setTitle(""); setSubtitle(""); setBadge(""); setLink("/catalog");
    setBgColor("#B40533"); setSortOrder(0); setImageUrl("");
    setIsActive(true); setEditingId(null); setError(null);
  };

  const handleEdit = (banner: BannerItem) => {
    setVersion(banner.updated_date);
    setConflict(false);
    setValidationAttempt(0);
    setStoreId(banner.store_id ?? null);
    setFrames(banner.story_frames ?? []);
    setAdvertiser(banner.advertiser ?? ""); setErid(banner.erid ?? "");
    setChannels({
      web_enabled: banner.web_enabled ?? true,
      hero_enabled: banner.hero_enabled ?? true,
      stories_enabled: banner.stories_enabled ?? true,
      feed_enabled: banner.feed_enabled ?? false,
    });
    setStart(localTime(banner.starts_at));
    setEnd(localTime(banner.ends_at));
    setSelectedImage(null);
    setSelectedMobile(null);
    setVideoFile(null); setVideoUrl(banner.story_video_url ?? "");
    setPushTitle(banner.push_title ?? ""); setPushBody(banner.push_body ?? "");
    setPushSent(!!banner.push_sent); setHadPush(!!banner.push_title);
    setMobileImage(banner.mobile_image_url ?? ""); setButtonText(banner.button_text ?? "");
    setTitle(banner.title); setSubtitle(banner.subtitle ?? ""); setBadge(banner.badge ?? "");
    setLink(banner.link ?? ""); setBgColor(banner.bg_color); setSortOrder(banner.sort_order);
    setImageUrl(banner.image_url ?? ""); setIsActive(banner.is_active);
    setEditingId(banner.id); setShowCreate(true); setError(null);
  };

  useEffect(() => {
    if (showCreate) {
      document.getElementById("banner-heading")?.scrollIntoView({ block: "start" });
    }
  }, [showCreate, editorKey]);

  useEffect(() => {
    if (error && showCreate) document.getElementById("banner-alert")?.scrollIntoView({ block: "center" });
  }, [error, showCreate]);

  useEffect(() => {
    if (!validationAttempt) return;
    const alert = document.getElementById("banner-field-error");
    const section = alert?.closest("details");
    if (section) section.open = true;
    alert?.focus({ preventScroll: true });
    alert?.scrollIntoView({ block: "center" });
  }, [validationAttempt]);

  const [isPending, startTransition] = useTransition();

  const loadBanners = useCallback(async (signal?: AbortSignal) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const data = await adminApiClient.get<BannerList>("/api/admin/banners", {
        page, limit, q: query.trim() || undefined,
        is_active: activity || undefined, has_image: hasImage || undefined,
      }, { Authorization: `Bearer ${token}` }, signal);
      if (signal?.aborted) return;
      if (page > Math.max(1, data.pages)) setPage(Math.max(1, data.pages));
      else setResult(data);
    } catch (error: unknown) {
      if (signal?.aborted) return;
      setResult(null);
      setLoadError(getAdminErrorMessage(error, "Не удалось загрузить баннеры"));
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, [page, limit, query, activity, hasImage, setPage]);

  const [liveRevision, setLiveRevision] = useState(0);
  useListRequest(loadBanners, !!initialData, query ? 250 : 0, liveRevision);
  useLiveReload("banners", () => setLiveRevision(value => value + 1));

  function validateBanner() {
    if (!title.trim()) {
      return { field: "title", message: "Введите заголовок баннера." };
    }
    if (!videoFile && videoUrl.trim() && !validStoryVideo(videoUrl.trim())) {
      return { field: "video", message: "Укажите HTTPS-ссылку на MP4 или выберите видео из медиатеки." };
    }
    for (const [index, frame] of frames.entries()) {
      if (!frame.file && !frame.image_url?.trim() && !frame.video_url?.trim()) {
        return { field: `frame-${index}`, message: `Кадр ${index + 1} — добавьте фото или видео.` };
      }
      if (frame.video_url?.trim() && !validStoryVideo(frame.video_url.trim())) {
        return { field: `frame-${index}`, message: `Кадр ${index + 1} — укажите ссылку на MP4 из медиатеки или по HTTPS.` };
      }
    }
    if (!pushSent && hasPush && (!pushTitle.trim() || !pushBody.trim())) {
      return { field: "push", message: "Заполните заголовок и текст пуша или очистите оба поля." };
    }
    if (!Object.values(channels).some(Boolean)) {
      return { field: "channels", message: "Выберите хотя бы одно место показа баннера." };
    }
    if (start && end && new Date(start + "+03:00") >= new Date(end + "+03:00")) {
      return { field: "dates", message: "Завершение показа должно быть позже начала." };
    }
    return null;
  }

  const issue = validationAttempt ? validateBanner() : null;
  const fieldError = (field: string) => issue?.field === field
    ? <p id="banner-field-error" tabIndex={-1} role="alert" className="text-error mt-2 text-sm font-medium">{issue.message}</p>
    : null;

  const reloadEditor = async () => {
    const token = getStoredAdminAccessToken();
    if (!token || editingId === null || !await confirmAction(
      "Загрузить новую версию баннера? Несохранённые правки будут потеряны.",
      { accept: "Загрузить", cancel: "К правкам" },
    )) return;
    startTransition(async () => {
      try {
        const latest = await adminApiClient.get<BannerList>("/api/admin/banners", { banner_id: editingId }, {
          Authorization: `Bearer ${token}`,
        });
        const banner = latest.items.find(item => item.id === editingId);
        if (banner) handleEdit(banner);
        else setError("Баннер удалён. Скопируйте нужный текст перед закрытием формы.");
      } catch (error) {
        setError(getAdminErrorMessage(error, "Не удалось загрузить баннер. Ваши правки остались в форме."));
      }
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = getStoredAdminAccessToken();
    if (!token || conflict || isPending) return;
    if (validateBanner()) {
      setError(null);
      setValidationAttempt(validationAttempt + 1);
      return;
    }
    setValidationAttempt(0);

    if (hasPush && isActive && !pushSent && !await confirmAction(
      `Сохранить баннер с рассылкой?\n${storeLabel(storeId)}\nПри публикации уведомление получат покупатели с согласием на рекламу.\n\n${pushTitle.trim()}\n${pushBody.trim()}`,
      { accept: "Сохранить с push", cancel: "К правкам" },
    )) return false;

    return saveInTransition(startTransition, async () => {
      try {
        setError(null);
        let image = imageUrl.trim();
        if (selectedImage) {
          const uploaded = await adminUploadApi.uploadImage({ file: selectedImage, entity_type: "banner" }, token);
          image = uploaded.url;
          setImageUrl(image);
          setSelectedImage(null);
        }
        let mobile = mobileImage.trim();
        if (selectedMobile) {
          const uploaded = await adminUploadApi.uploadImage({ file: selectedMobile, entity_type: "banner" }, token);
          mobile = uploaded.url;
          setMobileImage(mobile);
          setSelectedMobile(null);
        }
        let video = videoUrl.trim();
        if (videoFile) {
          video = (await adminUploadApi.uploadStoryVideo(videoFile, token)).url;
          setVideoUrl(video);
          setVideoFile(null);
        }
        const ready = [...frames];
        for (const [i, frame] of ready.entries()) {
          const { file, ...saved } = frame;
          if (!file) continue;
          if (file.type === "video/mp4") {
            saved.video_url = (await adminUploadApi.uploadStoryVideo(file, token)).url;
          } else {
            saved.image_url = (await adminUploadApi.uploadImage({ file, entity_type: "banner" }, token)).url;
          }
          ready[i] = saved;
          setFrames([...ready]);
        }
        const payload = {
            ...(version !== undefined && { expected_updated_date: version }),
            store_id: storeId,
            advertiser: advertiser.trim() || null,
            erid: erid.trim() || null,
            story_frames: ready.map(frame => ({
              title: frame.title?.trim() || null,
              subtitle: frame.subtitle?.trim() || null,
              button_text: frame.button_text?.trim() || null,
              link: frame.link?.trim() || null,
              image_url: frame.image_url?.trim() || null,
              video_url: frame.video_url?.trim() || null,
              duration_seconds: frame.duration_seconds ?? null,
            })),
            story_video_url: video || null,
            ...channels,
            starts_at: timestamp(start),
            ends_at: timestamp(end),
            title: title.trim(),
            subtitle: subtitle.trim() || null,
            ...(!pushSent && (hasPush || hadPush) ? {
              push_title: pushTitle.trim() || null,
              push_body: pushBody.trim() || null,
            } : {}),
            button_text: buttonText.trim() || null,
            mobile_image_url: mobile || null,
            badge: badge.trim() || null,
            link: link.trim() || null,
            bg_color: bgColor,
            sort_order: Number(sortOrder) || 0,
            is_active: isActive,
            image_url: image || null,
          };
        if (editingId !== null) {
          await adminApiClient.patch(`/api/admin/banners/${editingId}`, payload, { Authorization: `Bearer ${token}` });
        } else {
          await adminApiClient.post("/api/admin/banners", payload, { Authorization: `Bearer ${token}` });
        }
        resetForm();
        setShowCreate(false);
        await loadBanners();
        return true;
      } catch (error: unknown) {
        if (error instanceof AdminApiError && error.status === 409) setConflict(true);
        setError(getAdminErrorMessage(error, "Не удалось сохранить баннер"));
        requestAnimationFrame(changes.bindings.onChange);
      }
    });
  };

  const handleDelete = async (bannerId: number) => {
    if (!await confirmAction("Удалить баннер?")) return;
    const token = getStoredAdminAccessToken();
    if (!token) return;

    startTransition(async () => {
      try {
        await adminApiClient.delete(`/api/admin/banners/${bannerId}`, {
          Authorization: `Bearer ${token}`,
        });
        if (editingId === bannerId) {
          resetForm();
          setShowCreate(false);
        }
        await loadBanners();
      } catch (error: unknown) {
        setError(getAdminErrorMessage(error, "Не удалось удалить баннер"));
      }
    });
  };

  return (
    <div className="shift-banners space-y-4 lg:space-y-6">
      <div id="banner-heading" className="shift-list-head flex scroll-mt-5 flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-text-primary text-2xl font-bold sm:text-3xl"><span className="hidden lg:inline">Маркетинговые баннеры</span><span className="lg:hidden">Баннеры</span></h1>
          <p className="hidden text-xs text-slate-500 lg:block">На сайте показываются первые три доступных баннера. В приложении отдельно настраиваются верхний баннер, истории и карточки в ленте.</p>
        </div>

        <Button disabled={isPending} onClick={() => guardNavigation(() => { resetForm(); setShowCreate(!showCreate); })} className="gap-2 max-lg:px-3">
          {showCreate ? <X size={16} /> : <Plus size={16} />}
          {showCreate ? "Отмена" : <>Добавить<span className="hidden lg:inline">баннер</span></>}
        </Button>
      </div>

      {loadError && <div role="alert" className="space-y-3 text-error"><p>{loadError}</p><Button disabled={isLoading || isPending} variant="secondary" onClick={() => void loadBanners()}>Повторить загрузку</Button></div>}
      {error && <div id="banner-alert" className="bg-error/5 text-error flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-sm">
        <p role="alert">{error}</p>
        {conflict && <Button disabled={isPending} variant="secondary" onClick={() => void reloadEditor()}>Загрузить новую версию</Button>}
      </div>}
      {showCreate && (
        <form key={editorKey} inert={isPending} id="banner-editor" {...changes.bindings} onSubmit={changes.submit(handleCreate)} className="space-y-2 lg:space-y-4 lg:rounded-2xl lg:border lg:border-slate-200 lg:bg-white lg:p-6 lg:shadow-xs">
          <h2 className="text-sm font-bold text-slate-900">{editingId === null ? "Новый баннер" : "Редактирование баннера"}</h2>

          {channels.web_enabled && (
            <section aria-label="Предпросмотр баннера на сайте" className="bg-bg-secondary flex flex-col gap-3 rounded-2xl p-3 sm:flex-row sm:items-center sm:gap-6 sm:p-4">
              <div className="w-full min-w-0 max-w-md">
                <BannerCover banner={{
                  id: editingId ?? 0, title: title.trim() || "Заголовок баннера", subtitle: subtitle.trim(),
                  badge: badge.trim(), button_text: buttonText.trim(), image_url: imageUrl.trim(), bg_color: bgColor,
                }} file={selectedImage} />
              </div>
              <div className="min-w-0 text-xs leading-relaxed [overflow-wrap:anywhere]">
                <p className="text-text-primary font-bold">На главной сайта</p>
                <p className="text-text-secondary">{storeLabel(storeId)} · {isActive ? "Показ включён" : "Скрыт"}</p>
                <p className="text-text-secondary">{link.trim() || "/catalog"}</p>
              </div>
            </section>
          )}
          <AdminSection title="Текст и переход" icon={Link2} initiallyOpen>
          <label className="mb-4 block min-w-0 text-xs font-semibold text-slate-700">
            Где показывать рекламу
            <select name="store_id" className={filterClass} value={storeId ?? ""}
              onChange={event => setStoreId(event.target.value ? Number(event.target.value) : null)}>
              <option value="">Все магазины</option>
              {storeId != null && !storeLabels.has(storeId) && <option value={storeId}>{storeLabel(storeId)}</option>}
              {stores.map(store => <option key={store.id} value={store.id}>{storeLabel(store.id)}</option>)}
            </select>
          </label>
          {storesError && <p role="alert" className="mb-3 text-sm text-red-700">
            Не удалось загрузить магазины.{" "}
            <button type="button" className="underline" onClick={() => setStoresRevision(value => value + 1)}>Повторить</button>
          </p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="banner-title" className="block text-xs font-semibold text-slate-700 mb-1">Заголовок *</label>
              <input
                id="banner-title"
                maxLength={255}
                className="w-full rounded-xl border border-slate-200 p-2.5 text-xs outline-none focus:border-emerald-500"
                placeholder="Свежие яблоки со скидкой 20%"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
              {fieldError("title")}
            </div>
            <div>
              <label htmlFor="banner-button" className="block text-xs font-semibold text-slate-700 mb-1">Текст кнопки</label>
              <input id="banner-button" maxLength={32} placeholder="К товарам"
                className="w-full rounded-xl border border-slate-200 p-2.5 text-xs outline-none focus:border-emerald-500"
                value={buttonText} onChange={(e) => setButtonText(e.target.value)} />
            </div>
            <div>
              <label htmlFor="banner-link" className="block text-xs font-semibold text-slate-700 mb-1">Ссылка</label>
              <input
                id="banner-link" inputMode="url" autoCapitalize="none" spellCheck={false}
                maxLength={500}
                className="w-full rounded-xl border border-slate-200 p-2.5 text-xs outline-none focus:border-emerald-500"
                placeholder="/catalog"
                value={link}
                onChange={(e) => setLink(e.target.value)}
              />
              <p className="mt-1 text-xs text-slate-500">
                Для покупки из истории укажите путь к товару вида /product/moloko. Для подборки вставьте ссылку на раздел каталога.
              </p>
            </div>
            <div>
              <label htmlFor="banner-subtitle" className="block text-xs font-semibold text-slate-700 mb-1">Подзаголовок</label>
              <input
                id="banner-subtitle"
                maxLength={255}
                className="w-full rounded-xl border border-slate-200 p-2.5 text-xs outline-none focus:border-emerald-500"
                placeholder="Только до конца недели"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="banner-badge" className="block text-xs font-semibold text-slate-700 mb-1">Бейдж на сайте</label>
              <input
                id="banner-badge"
                maxLength={100}
                className="w-full rounded-xl border border-slate-200 p-2.5 text-xs outline-none focus:border-emerald-500"
                placeholder="Хит сезона"
                value={badge}
                onChange={(e) => setBadge(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="banner-bg-color" className="block text-xs font-semibold text-slate-700 mb-1">Цвет подложки</label>
              <div className="border-border focus-within:border-accent-primary relative flex h-10 items-center gap-2 rounded-xl border px-3 text-sm">
                <span className="border-border size-6 rounded-md border" style={{ backgroundColor: bgColor }} />
                <span className="font-mono uppercase">{bgColor}</span>
                <input
                  id="banner-bg-color"
                  type="color"
                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                  value={/^#[0-9a-f]{6}$/i.test(bgColor) ? bgColor : "#059669"}
                  onChange={(event) => setBgColor(event.target.value)}
                />
              </div>
            </div>
          </div>

          </AdminSection>
          <AdminSection title="Пуш при публикации" icon={Megaphone} initiallyOpen>
            <fieldset disabled={isPending || pushSent} className="min-w-0 space-y-3 rounded-xl border border-slate-200 p-4">
              <p className="text-sm text-slate-600">
                {pushSent ? "Рассылка сформирована. Повторной отправки при изменении баннера не будет." :
                  <>{storeId == null ? "Пуш получат покупатели всех магазинов." :
                    `Пуш получат только покупатели, у которых в приложении выбран магазин «${storeLabel(storeId)}».`} Нужны согласие на рекламу и разрешение на уведомления. Для публикации без пуша оставьте оба поля пустыми.</>}
              </p>
              <label className="block text-xs font-semibold">Заголовок пуша
                <input className={filterClass} name="push_title" maxLength={65} value={pushTitle} onChange={e => setPushTitle(e.target.value)} />
              </label>
              <label className="block text-xs font-semibold">Текст пуша
                <textarea className={filterClass} name="push_body" maxLength={180} rows={3} value={pushBody} onChange={e => setPushBody(e.target.value)} />
              </label>
              {fieldError("push")}
              {hasPush && !pushSent && <p className="text-sm font-medium text-amber-800">
                {isActive ? "После начала показа баннера уведомление уйдёт автоматически." : "Рассылка начнётся после активации баннера в период показа."}
              </p>}
            </fieldset>
          </AdminSection>
          <AdminSection title="Обложки" icon={Images}>
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { name: "image_url", label: "Изображение баннера", mobile: false, file: selectedImage, setFile: setSelectedImage, url: imageUrl, setUrl: setImageUrl },
              { name: "mobile_image_url", label: "Обложка в приложении", mobile: true, file: selectedMobile, setFile: setSelectedMobile, url: mobileImage, setUrl: setMobileImage },
            ].map(({ name, label, mobile, file, setFile, url, setUrl }) => (
              <div key={name} className="min-w-0 space-y-2">
                <span className="block text-xs font-semibold">{label}</span>
                {file ? (
                  <FilePreview file={file} />
                ) : (
                  <BannerImage src={url} className="bg-bg-secondary h-32 w-full rounded-lg object-contain" />
                )}
                {(file || url.trim()) && (
                  <button
                    type="button"
                    disabled={isPending}
                    title="Убрать фото из баннера и оставить файл в медиатеке"
                    className="text-error inline-flex items-center gap-2 text-sm font-semibold hover:underline disabled:opacity-50"
                    onClick={() => {
                      setFile(null);
                      setUrl("");
                      changes.bindings.onChange();
                    }}
                  >
                    <Trash2 size={16} />
                    {mobile ? "Убрать обложку" : "Удалить изображение"}
                  </button>
                )}
                <label className="border-border hover:bg-bg-hover focus-within:border-accent-primary flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed p-2 text-sm font-bold">
                  <ImagePlus className="text-accent-primary shrink-0" size={18} />
                  {file || url.trim() ? "Заменить изображение" : "Загрузить изображение"}
                  <input
                    className="sr-only"
                    type="file"
                    aria-label={label}
                    accept="image/jpeg,image/png,image/webp"
                    disabled={isPending}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) setFile(file);
                      event.target.value = "";
                    }}
                  />
                </label>
                <MediaPicker kind="image" label={mobile ? "Фото приложения из медиатеки" : "Обложка из медиатеки"}
                  onSelect={value => {
                    setFile(null);
                    setUrl(value);
                    changes.bindings.onChange();
                  }} />
                <p className="text-text-secondary text-xs">{mobile ? "Рекомендуем квадратное фото. Без него приложение покажет основное изображение." : "Фото необязательно. При сохранении файл попадёт в медиатеку."}</p>
                {file ? (
                  url.trim() && <button type="button" className="text-text-secondary text-xs font-semibold" disabled={isPending} onClick={() => {
                    setFile(null);
                    changes.bindings.onChange();
                  }}>
                    Отменить выбор файла
                  </button>
                ) : (
                  <label className="block text-xs font-semibold">
                    {mobile ? "Или вставьте ссылку на обложку" : "Или вставьте ссылку на изображение"}
                    <input
                      className="border-border mt-1 w-full rounded-xl border p-2.5 font-normal"
                      id={mobile ? "banner-mobile" : "banner-image"}
                      name={name}
                      placeholder="/media/banner/…"
                      value={url}
                      maxLength={500}
                      onChange={(event) => setUrl(event.target.value)}
                    />
                  </label>
                )}
              </div>
            ))}
          </div>
          </AdminSection>
          <AdminSection title="Места и время показа" icon={CalendarClock}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold">Порядок
              <input className="mt-1 w-full rounded-xl border border-slate-200 p-2.5" name="sort_order" type="number" min={0} max={2147483647} value={sortOrder} onChange={(e) => setSortOrder(Number(e.target.value))} />
            </label>
            <label className="flex items-center gap-2 self-start text-xs font-semibold sm:mt-7">
              <input name="is_active" type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Активен
            </label>
          </div>
          <fieldset className="min-w-0 space-y-3 rounded-xl bg-slate-50 p-4">
            <legend className="text-sm font-bold">Места и время показа</legend>
            {channels.feed_enabled && (
              <p className="text-xs text-slate-600">В настройках приложения включите раздел «Карточки акций» и выберите его место в ленте.</p>
            )}
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {placements.map(([key, label]) => (
                <label key={key} className="flex min-h-9 items-center gap-2 text-sm">
                  <input type="checkbox" name={key} checked={channels[key]} className="size-4 accent-emerald-700"
                    onChange={e => setChannels({ ...channels, [key]: e.target.checked })} />
                  {label}
                </label>
              ))}
            </div>
            {fieldError("channels")}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="min-w-0 text-xs font-semibold">Начало по Москве
                <input type="datetime-local" step="1" name="starts_at" className={filterClass} value={start}
                  onChange={e => setStart(e.target.value)} />
              </label>
              <label className="min-w-0 text-xs font-semibold">Завершение по Москве
                <input type="datetime-local" step="1" name="ends_at" className={filterClass} value={end}
                  onChange={e => setEnd(e.target.value)} />
              </label>
            </div>
            <p className="text-xs text-slate-600">Оставьте даты пустыми для показа без ограничения по времени. Снимите отметку «Активен», чтобы приостановить все показы.</p>
            {fieldError("dates")}
          </fieldset>
          </AdminSection>
          <AdminSection title={`Кадры истории · ${frames.length} из 20`} icon={Film}>
          <fieldset disabled={isPending} className="min-w-0 space-y-4 rounded-xl border border-slate-200 p-4">
            <legend className="px-1 text-sm font-bold">Кадры истории · {frames.length} из 20</legend>
            <p className="text-xs leading-relaxed text-slate-600">
              Пока список пуст, показывается обложка или одиночное видео. После добавления кадров покупатель увидит их по порядку.
              Касание справа листает кадры, свайп переключает акции. Заголовок, ссылка и кнопка по умолчанию берутся из баннера.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex min-h-11 cursor-pointer items-center rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white">
                Добавить фото и видео
                <input className="sr-only" type="file" multiple name="frame-files" disabled={frames.length >= 20}
                  accept="image/jpeg,image/png,image/webp,video/mp4" onChange={e => {
                    const files = Array.from(e.target.files ?? []);
                    e.target.value = "";
                    if (!files.length) return;
                    if (frames.length + files.length > 20) return setError("В серии может быть до 20 кадров.");
                    const bad = files.find(file => !validateFrameFile(file));
                    if (bad) return setError(`${bad.name} — выберите JPG, PNG, WebP до 5 МБ или MP4 до 20 МБ.`);
                    setError(null);
                    changeFrames([...frames, ...files.map(file => ({ file }))]);
                    setChannels({ ...channels, stories_enabled: true });
                  }} />
              </label>
              <MediaPicker kind="image" label="Кадр из фото" disabled={frames.length >= 20}
                onSelect={url => { changeFrames([...frames, { image_url: url }]); setChannels({ ...channels, stories_enabled: true }); }} />
              <MediaPicker kind="video" label="Кадр из видео" disabled={frames.length >= 20}
                onSelect={url => { changeFrames([...frames, { video_url: url }]); setChannels({ ...channels, stories_enabled: true }); }} />
              <button type="button" disabled={frames.length >= 20} className="min-h-11 text-sm font-semibold text-emerald-800"
                onClick={() => changeFrames([...frames, {}])}>Добавить по ссылке</button>
            </div>
            {frames.map((frame, i) => {
              const update = (patch: DraftFrame) => changeFrames(frames.map((item, n) => n === i ? { ...item, ...patch } : item));
              const video = !!frame.video_url || frame.file?.type === "video/mp4";
              return (
                <section key={i} className="min-w-0 space-y-3 rounded-xl bg-slate-50 p-3">
                  {fieldError(`frame-${i}`)}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold">Кадр {i + 1} · {video ? "Видео" : "Фото"}</h4>
                    <div className="flex gap-2 text-sm font-semibold">
                      <button type="button" aria-label={`Поднять кадр ${i+1}`} disabled={!i} className="size-10 rounded-lg bg-white disabled:opacity-40" onClick={() => moveFrame(i, -1)}>↑</button>
                      <button type="button" aria-label={`Опустить кадр ${i+1}`} disabled={i === frames.length-1} className="size-10 rounded-lg bg-white disabled:opacity-40" onClick={() => moveFrame(i, 1)}>↓</button>
                      <button type="button" aria-label={`Убрать кадр ${i+1}`} className="px-2 text-red-700" onClick={() => changeFrames(frames.filter((_, n) => n !== i))}>Убрать</button>
                    </div>
                  </div>
                  <div className="flex min-w-0 flex-col gap-3 sm:flex-row">
                    <div className="max-w-32 shrink-0 space-y-2">
                      <FramePreview frame={frame} />
                      {frame.file && <p className="break-all text-xs">{frame.file.name}</p>}
                      <label className="block cursor-pointer text-xs font-semibold text-emerald-800">Заменить файл
                        <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,video/mp4" onChange={e => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          if (!validateFrameFile(file)) return setError("Выберите JPG, PNG, WebP до 5 МБ или MP4 до 20 МБ.");
                          setError(null);
                          update({ file, image_url: null, video_url: null });
                        }} />
                      </label>
                    </div>
                    <div className="grid min-w-0 flex-1 gap-3 text-xs font-semibold md:grid-cols-2">
                      {(!frame.file || video) && <label>{video ? "Обложка видео" : "Фото"} · URL
                        <input className={filterClass} value={frame.image_url ?? ""} maxLength={500}
                          onChange={e => update({ image_url: e.target.value })} />
                      </label>}
                      {!frame.file && <label>Видео · URL MP4
                        <input className={filterClass} value={frame.video_url ?? ""} maxLength={500}
                          onChange={e => update({ video_url: e.target.value })} />
                      </label>}
                      <label>Заголовок
                        <input className={filterClass} value={frame.title ?? ""} placeholder={title} maxLength={255} onChange={e => update({ title: e.target.value })} />
                      </label>
                      <label>Описание
                        <textarea className={filterClass} value={frame.subtitle ?? ""} maxLength={500} onChange={e => update({ subtitle: e.target.value })} />
                      </label>
                      <label>Ссылка
                        <input className={filterClass} value={frame.link ?? ""} placeholder={link} maxLength={500} onChange={e => update({ link: e.target.value })} />
                      </label>
                      <label>Кнопка
                        <input className={filterClass} value={frame.button_text ?? ""} placeholder={buttonText || "К товарам"} maxLength={32} onChange={e => update({ button_text: e.target.value })} />
                      </label>
                      {!video && <label>Время показа фото, сек.
                        <input className={filterClass} type="number" min={1} max={120} placeholder="Из настроек" value={frame.duration_seconds ?? ""}
                          onChange={e => update({ duration_seconds: e.target.value ? Number(e.target.value) : null })} />
                      </label>}
                    </div>
                  </div>
                </section>
              );
            })}
          </fieldset>
          </AdminSection>
          <AdminSection title="Видео для истории" icon={Video}>
          <fieldset className="border-border min-w-0 space-y-3 rounded-xl border p-4" disabled={isPending}>
            <legend className="px-1 text-sm font-bold">Видео для истории</legend>
            <p className="text-text-secondary text-xs leading-relaxed">
              Вертикальный MP4, H.264, до 20 МБ. Звук включается по нажатию.
              До загрузки видео и при ошибке покупатель увидит обложку.
            </p>
            <label className="border-border hover:bg-bg-hover flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-dashed px-3 text-sm font-semibold">
              {videoFile || videoUrl ? "Заменить видео" : "Загрузить видео"}
              <input type="file" accept="video/mp4,.mp4" className="sr-only" onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                if (file.type !== "video/mp4" || !file.name.toLowerCase().endsWith(".mp4") || !file.size || file.size > 20 * 1024 * 1024) {
                  setError("Выберите видео MP4 размером до 20 МБ.");
                  return;
                }
                setError(null);
                setVideoFile(file);
                setChannels({ ...channels, stories_enabled: true });
                changes.bindings.onChange();
              }} />
            </label>
            <MediaPicker kind="video" label="Видео из медиатеки" onSelect={url => {
              setVideoFile(null);
              setVideoUrl(url);
              setChannels({ ...channels, stories_enabled: true });
              changes.bindings.onChange();
            }} />
            {videoFile ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="break-all">{videoFile.name}</span>
                <button type="button" onClick={() => setVideoFile(null)}>Отменить выбор видео</button>
              </div>
            ) : (
              <label className="block text-xs font-semibold">
                Или вставьте ссылку на MP4
                <input name="story_video_url" className={filterClass} value={videoUrl} maxLength={500}
                  placeholder="https://…/story.mp4" onChange={(e) => setVideoUrl(e.target.value)} />
              </label>
            )}
            {fieldError("video")}
            {(videoFile ? videoPreview : validStoryVideo(videoUrl.trim())) && (
              <video className="mx-auto max-h-80 w-full rounded-xl bg-black" controls muted playsInline
                preload="metadata" src={videoFile ? videoPreview : videoUrl.trim()} aria-label="Предпросмотр истории" />
            )}
            {!videoFile && videoUrl && (
              <button type="button" className="text-error text-sm font-semibold" onClick={() => {
                setVideoUrl("");
                changes.bindings.onChange();
              }}>Убрать видео из истории</button>
            )}
            <p className="text-sm text-slate-600">
              {!channels.stories_enabled
                ? "Показ историй выключен. Видео останется в настройках баннера."
                : channels.hero_enabled
                  ? "Обложка открывает историю, а кнопка ведёт к товарам. Включите раздел «Истории» в настройках приложения."
                  : "История доступна в ленте историй. Включите этот раздел в настройках приложения."}
            </p>
          </fieldset>
          </AdminSection>
          <AdminSection title="Реклама в приложении" icon={Megaphone}>
          <fieldset disabled={isPending} className="min-w-0 space-y-3 rounded-xl border border-slate-200 p-4">
            <legend className="px-1 text-sm font-bold">Реклама в приложении</legend>
            <p className="text-xs text-slate-600">Пометка «Реклама» видна на обложке и каждом кадре. При нажатии открываются сведения об акции.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold">Рекламодатель
                <input className={filterClass} name="advertiser" value={advertiser} maxLength={255}
                  onChange={e => setAdvertiser(e.target.value)} />
              </label>
              <label className="text-xs font-semibold">ERID
                <input className={filterClass} name="erid" value={erid} maxLength={100} pattern="\S+"
                  onChange={e => setErid(e.target.value)} />
              </label>
            </div>
          </fieldset>
          </AdminSection>
          <div className="flex justify-end pt-2">
            <Button type="submit" data-quick-save className="max-lg:w-full" disabled={isPending || conflict || !!validateBanner() || (editingId !== null && !changes.changed && !hasPendingUpload)}>
              {isPending ? "Сохранение..." : editingId === null ? "Создать баннер" : "Сохранить баннер"}
            </Button>
          </div>
        </form>
      )}

      <div className={showCreate ? "max-lg:hidden" : undefined}>
      <section aria-label="Фильтры баннеров" className="border-border bg-bg-primary mb-4 space-y-3 rounded-2xl border p-3 sm:p-5">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-[2fr_1fr_1fr]">
          <label className="min-w-0 space-y-2 text-sm font-bold col-span-2 lg:col-span-1">
            <span className="max-lg:sr-only">Поиск</span>
            <span className="relative block">
              <Search size={16} aria-hidden className="text-text-muted absolute top-1/2 left-3 -translate-y-1/2" />
              <input type="search" maxLength={255} className={filterClass + " pl-9"}
                placeholder="Название или ссылка"
                value={query} disabled={isPending}
                onChange={(event) => changeFilters({ q: event.target.value })} />
            </span>
          </label>
          <label className="space-y-2 text-sm font-bold">
            <span className="block">Активность</span>
            <select name="is_active" className={filterClass} disabled={isPending} value={activity}
              onChange={(event) => changeFilters({ is_active: event.target.value })}>
              <option value="">Все баннеры</option>
              <option value="true">Активные</option>
              <option value="false">Неактивные</option>
            </select>
          </label>
          <label className="space-y-2 text-sm font-bold">
            <span className="block">Изображение</span>
            <select name="has_image" className={filterClass} disabled={isPending} value={hasImage}
              onChange={(event) => changeFilters({ has_image: event.target.value })}>
              <option value="">Все</option>
              <option value="true">С изображением</option>
              <option value="false">Без изображения</option>
            </select>
          </label>
        </div>
        <div className="border-border flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <div className="flex items-center gap-2">
            <span role="status" className="text-text-secondary text-sm tabular-nums">
              {result ? `Найдено: ${result.total}` : ""}
            </span>
            <button type="button" aria-label="Обновить статистику баннеров" title="Обновить статистику баннеров"
              disabled={isLoading || isPending} onClick={() => setLiveRevision(value => value + 1)}
              className="text-accent-primary hover:bg-bg-secondary inline-flex size-11 items-center justify-center rounded-xl disabled:opacity-60">
              <RefreshCw size={17} aria-hidden className={isLoading ? "motion-safe:animate-spin" : undefined} />
            </button>
          </div>
          <button type="button" className="text-accent-primary inline-flex items-center gap-2 text-sm font-bold hover:underline disabled:no-underline disabled:opacity-50"
            disabled={!filtered || isPending} onClick={() => changeFilters({ q: "", is_active: "", has_image: "" })}>
            <RotateCcw size={14} /> Сбросить фильтры
          </button>
        </div>
      </section>

      {!isLoading && !loadError && result?.total === 0 && (
        <p className="border-border bg-bg-primary text-text-secondary rounded-xl border p-8 text-center text-sm">
          {filtered ? "По выбранным фильтрам баннеров нет" : "Баннеров пока нет"}
        </p>
      )}
      <div aria-busy={isLoading} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {result?.items.map((b) => (
          <article
            key={b.id}
            className="border-border bg-bg-primary hover:border-accent-primary relative flex min-w-0 flex-col justify-between rounded-2xl border p-4 shadow-xs transition-colors sm:p-5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-bold ${b.is_active ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"}`}>
                  <span aria-hidden className="size-1.5 rounded-full bg-current" />
                  {b.is_active ? "Включён" : "Выключен"}
                </span>
                {b.badge && (
                  <span className="bg-bg-secondary text-text-secondary min-w-0 rounded-md px-2 py-1 text-xs font-semibold [overflow-wrap:anywhere]">
                    {b.badge}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  aria-label={`Редактировать ${b.title}`}
                  disabled={isPending}
                  onClick={() => guardNavigation(() => handleEdit(b))}
                  className="border-border hover:bg-bg-hover inline-flex size-11 lg:size-9 items-center justify-center rounded-lg border transition after:absolute after:inset-0 after:cursor-pointer after:rounded-2xl disabled:opacity-50"
                >
                  <Edit size={17} />
                </button>
                <button
                  type="button"
                  aria-label={`Удалить ${b.title}`}
                  disabled={isPending}
                  onClick={() => handleDelete(b.id)}
                  className="border-border text-error relative z-10 inline-flex size-11 lg:size-9 items-center justify-center rounded-lg border transition hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 size={17} />
                </button>
              </div>
            </div>
            <div className="mt-3 flex flex-1 items-center gap-3">
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <h3 className="text-text-primary text-base font-bold">{b.title}</h3>
                {b.subtitle && <p className="text-text-secondary mt-1 text-sm">{b.subtitle}</p>}
              </div>
              <BannerImage src={b.image_url || b.mobile_image_url} className="size-16 shrink-0 rounded-lg object-contain sm:size-20" />
            </div>
            <div className="mt-3 flex flex-wrap gap-1">
              <span className="max-w-full rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800 [overflow-wrap:anywhere]">
                {b.store_title || storeLabel(b.store_id)}
              </span>
              {Boolean(b.story_frames?.length) && <span className="text-xs font-bold text-emerald-800">Кадров · {b.story_frames?.length}</span>}
              {!b.story_frames?.length && b.story_video_url && <span className="rounded-md bg-emerald-50 px-2 py-1 text-xs text-emerald-800">Видео</span>}
              {placements.map(([key, label]) => (b[key] ?? defaults[key]) && (
                <span key={key} className="rounded-md bg-slate-100 px-2 py-1 text-xs">{label}</span>
              ))}
            </div>
            {(b.starts_at || b.ends_at) && (
              <p className="mt-2 text-xs text-slate-600">
                {b.starts_at && `С ${localTime(b.starts_at).replace("T", " ")} `}
                {b.ends_at && `до ${localTime(b.ends_at).replace("T", " ")} `}МСК
              </p>
            )}
            {b.clicks && (
              <details className="border-border relative z-10 mt-4 border-t pt-3 text-xs tabular-nums"
                onToggle={event => {
                  if (event.currentTarget.open && !isLoading) setLiveRevision(value => value + 1);
                }}>
                <summary className="text-text-secondary cursor-pointer leading-6">
                  Переходы · <strong className="text-text-primary">{b.clicks.total}</strong>
                  <span className="ml-2 inline-block">Уникальные · <strong className="text-text-primary">{b.clicks.unique}</strong></span>
                </summary>
                <table className="mt-2 w-full text-right leading-6">
                  <thead className="text-text-secondary">
                    <tr><th className="text-left">Источник</th><th>Всего</th><th>Уникальные</th></tr>
                  </thead>
                  <tbody>
                    {([["web", "Сайт"], ["hero", "Обложка"], ["story", "Истории"], ["feed", "Лента"], ["push", "Пуш"]] as const).map(([key, label]) => (
                      <tr key={key}>
                        <th scope="row" className="text-left font-medium">{label}</th>
                        <td>{b.clicks?.[key] ?? 0}</td>
                        <td>{b.clicks?.[key + "_unique"] ?? 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-text-secondary mt-2 leading-4">
                  Общий итог учитывает одного покупателя один раз на баннер даже при переходах с сайта и из приложения. Для гостей считаем отдельно каждый браузер и установку.
                </p>
              </details>
            )}
            <div className="border-border text-text-secondary mt-4 flex items-center justify-between gap-3 border-t pt-3 text-xs">
              <span className="min-w-0">
                <strong className="block break-words text-text-primary">{b.button_text || "К товарам"}</strong>
                <span className="block truncate">{b.link || "/catalog"}</span>
              </span>
              <span className="border-border size-4 shrink-0 rounded-full border" style={{ backgroundColor: b.bg_color }} />
            </div>
          </article>
        ))}
      </div>
      {result && (
        <Pagination label="Страницы баннеров" page={result.page} pages={result.pages} limit={result.limit}
          onLimitChange={changeLimit} onPageChange={setPage} disabled={isLoading || isPending} keepPosition />
      )}
      </div>
    </div>
  );
}
