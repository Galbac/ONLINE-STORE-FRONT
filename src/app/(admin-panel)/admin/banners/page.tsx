"use client";

import { Pagination, useListPagination } from "@/shared/ui/pagination";
import { guardNavigation } from "@/shared/lib/useUnsavedChanges";

import { useFormChanges, saveInTransition } from "@/shared/lib/useFormChanges";
import { confirmAction } from "@/shared/ui/action-dialog";
import { useCallback, useEffect, useState, useTransition } from "react";
import { Plus, Trash2, Pencil } from "lucide-react";
import { adminApiClient, getStoredAdminAccessToken, getAdminErrorMessage } from "@/shared/api";
import { Button } from "@/shared/ui";

interface BannerItem {
  id: number;
  title: string;
  subtitle?: string | null;
  badge?: string | null;
  link?: string | null;
  image_url?: string | null;
  bg_color: string;
  sort_order: number;
  is_active: boolean;
}

export default function AdminBannersPage() {
  const { page, setPage, limit, changeLimit } = useListPagination();
  const [pages, setPages] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [banners, setBanners] = useState<BannerItem[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [badge, setBadge] = useState("");
  const [link, setLink] = useState("/catalog");
  const [bgColor, setBgColor] = useState("#059669");
  const [sortOrder, setSortOrder] = useState(0);
  const [imageUrl, setImageUrl] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const changes = useFormChanges(showCreate ? editingId ?? "new" : null);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setTitle(""); setSubtitle(""); setBadge(""); setLink("/catalog");
    setBgColor("#059669"); setSortOrder(0); setImageUrl("");
    setIsActive(true); setEditingId(null); setError(null);
  };

  const handleEdit = (banner: BannerItem) => {
    setTitle(banner.title); setSubtitle(banner.subtitle ?? ""); setBadge(banner.badge ?? "");
    setLink(banner.link ?? ""); setBgColor(banner.bg_color); setSortOrder(banner.sort_order);
    setImageUrl(banner.image_url ?? ""); setIsActive(banner.is_active);
    setEditingId(banner.id); setShowCreate(true); setError(null);
  };

  
  const [isPending, startTransition] = useTransition();

  const loadBanners = useCallback(async (signal?: AbortSignal) => {
    const token = getStoredAdminAccessToken();
    if (!token) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await adminApiClient.get<{ items: BannerItem[]; pages: number }>("/api/admin/banners", { page, limit }, {
        Authorization: `Bearer ${token}`,
      }, signal);
      if (!signal?.aborted) {
        setPages(data.pages);
        if (page > Math.max(1, data.pages)) setPage(Math.max(1, data.pages));
        else setBanners(data.items);
        setHasLoaded(true);
      }
    } catch (error: unknown) {
      if (signal?.aborted) return;
      setBanners([]);
      setHasLoaded(false);
      setError(getAdminErrorMessage(error, "Не удалось загрузить баннеры"));
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, [page, limit, setPage]);

  useEffect(() => {
    const controller = new AbortController();
    void loadBanners(controller.signal);
    return () => controller.abort();
  }, [loadBanners]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const token = getStoredAdminAccessToken();
    if (!token) return;
    if (!title.trim()) {
      setError("Введите заголовок баннера.");
      return;
    }

    return saveInTransition(startTransition, async () => {
      try {
        setError(null);
        const payload = {
            title: title.trim(),
            subtitle: subtitle.trim() || null,
            badge: badge.trim() || null,
            link: link.trim() || null,
            bg_color: bgColor,
            sort_order: Number(sortOrder) || 0,
            is_active: isActive,
            image_url: imageUrl.trim() || null,
          };
        if (editingId !== null) {
          await adminApiClient.patch(`/api/admin/banners/${editingId}`, payload, { Authorization: `Bearer ${token}` });
        } else {
          await adminApiClient.post("/api/admin/banners", payload, { Authorization: `Bearer ${token}` });
        }
        resetForm();
        setTitle("");
        setSubtitle("");
        setBadge("");
        setShowCreate(false);
        await loadBanners();
        return true;
      } catch (error: unknown) {
        setError(getAdminErrorMessage(error, "Не удалось сохранить баннер"));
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
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900">Маркетинговые баннеры</h1>
          <p className="text-xs text-slate-500">Управление рекламными баннерами и акциями на главной странице</p>
        </div>

        <Button disabled={isPending} onClick={() => guardNavigation(() => { resetForm(); setShowCreate(!showCreate); })} className="gap-2">
          <Plus size={16} />
          {showCreate ? "Отмена" : "Добавить баннер"}
        </Button>
      </div>

      {error ? <div role="alert" className="space-y-3 text-error"><p>{error}</p><Button disabled={isLoading || isPending} variant="secondary" onClick={() => void loadBanners()}>Повторить загрузку</Button></div> : null}
      {isLoading ? <p role="status">Загрузка баннеров…</p> : null}
      {!isLoading && hasLoaded && banners.length === 0 ? <p role="status">Баннеров пока нет</p> : null}
      {showCreate && (
        <form {...changes.bindings} onSubmit={changes.submit(handleCreate)} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4 animate-in fade-in-0 duration-150">
          <h2 className="text-sm font-bold text-slate-900">{editingId === null ? "Новый баннер" : "Редактирование баннера"}</h2>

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
              <label htmlFor="banner-badge" className="block text-xs font-semibold text-slate-700 mb-1">Текст бейджа</label>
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
              <label htmlFor="banner-link" className="block text-xs font-semibold text-slate-700 mb-1">Ссылка</label>
              <input
                id="banner-link"
                maxLength={500}
                className="w-full rounded-xl border border-slate-200 p-2.5 text-xs outline-none focus:border-emerald-500"
                placeholder="/catalog"
                value={link}
                onChange={(e) => setLink(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="banner-bg-color" className="block text-xs font-semibold text-slate-700 mb-1">Цвет подложки</label>
              <input
                id="banner-bg-color"
                maxLength={50}
                className="w-full rounded-xl border border-slate-200 p-2.5 text-xs outline-none focus:border-emerald-500"
                placeholder="#059669"
                value={bgColor}
                onChange={(e) => setBgColor(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="text-xs font-semibold">Адрес изображения
              <input className="mt-1 w-full rounded-xl border border-slate-200 p-2.5" name="image_url" value={imageUrl} maxLength={500} onChange={(e) => setImageUrl(e.target.value)} />
            </label>
            <label className="text-xs font-semibold">Порядок
              <input className="mt-1 w-full rounded-xl border border-slate-200 p-2.5" name="sort_order" type="number" min={0} max={2147483647} value={sortOrder} onChange={(e) => setSortOrder(Number(e.target.value))} />
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input name="is_active" type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Активен
            </label>
          </div>
          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={isPending || (editingId !== null && !changes.changed)}>
              {isPending ? "Сохранение..." : editingId === null ? "Создать баннер" : "Сохранить баннер"}
            </Button>
          </div>
        </form>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {banners.map((b) => (
          <div
            key={b.id}
            className="group relative rounded-2xl border border-slate-200 bg-white p-6 shadow-xs flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                {b.badge ? (
                  <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    {b.badge}
                  </span>
                ) : <span />}
                <button type="button" aria-label={`Редактировать ${b.title}`} onClick={() => guardNavigation(() => handleEdit(b))} className="p-1 text-slate-500 hover:text-emerald-600"><Pencil size={16} /></button>
                <button
                  aria-label={`Удалить ${b.title}`}
                  disabled={isPending}
                  onClick={() => handleDelete(b.id)}
                  className="text-slate-300 hover:text-rose-500 transition p-1"
                  type="button"
                >
                  <Trash2 size={16} />
                </button>
              </div>
              <h3 className="mt-3 text-base font-bold text-slate-900">{b.title}</h3>
              {b.subtitle ? <p className="mt-1 text-xs text-slate-500">{b.subtitle}</p> : null}
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
              <span>Ссылка: {b.link ?? "/catalog"}</span>
              <span className="size-4 rounded-full border border-slate-200" style={{ backgroundColor: b.bg_color }} />
            </div>
          </div>
        ))}
      </div>
      <Pagination page={page} pages={pages} limit={limit} onLimitChange={changeLimit} onPageChange={setPage} disabled={isLoading || isPending} />
    </div>
  );
}
