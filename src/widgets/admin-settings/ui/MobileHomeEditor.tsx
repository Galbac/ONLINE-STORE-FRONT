"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Copy, X } from "lucide-react";
import { adminCategoryApi, type AdminCategoryListItemResponse } from "@/entities/admin-category";
import type { HomeSection, MobileHomeSettings } from "@/entities/admin-settings";
import { APP_INSTALL_PATH, storeListing } from "@/shared/lib/pwa-install/appStores";
import { getStoredAdminAccessToken } from "@/shared/api";

const titles: Record<HomeSection, string> = {
  shortcuts: "Быстрые действия",
  account: "Кнопки профиля",
  stories: "Истории",
  collections: "Подборки категорий",
  discounts: "Товары со скидкой",
  feed: "Карточки акций",
  popular: "Популярные товары",
  catalog: "Каталог",
};
type Tile = NonNullable<MobileHomeSettings["account_tiles"]>[number];
const tileNames: Record<Tile, string> = {
  loyalty: "Бонусы", favorites: "Избранное", orders: "Покупки", coupons: "Купоны",
};
const control = "mt-1 h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm focus:border-emerald-600";
const icon = "grid size-10 shrink-0 place-items-center rounded-lg hover:bg-slate-100 disabled:opacity-30";

export function homeChanges(before?: MobileHomeSettings, next?: MobileHomeSettings): Partial<MobileHomeSettings> {
  if (!before || !next) return {};
  return Object.fromEntries(Object.entries(next).filter(([key, value]) =>
    JSON.stringify(before[key as keyof MobileHomeSettings]) !== JSON.stringify(value),
  ));
}

export function move<T>(items: T[], index: number, by: number): T[] {
  const target = index + by;
  const source = items[index];
  const destination = items[target];
  if (source === undefined || destination === undefined) return items;
  const copy = items.slice();
  copy[index] = destination;
  copy[target] = source;
  return copy;
}

function Arrows({ index, length, title, change }: {
  index: number; length: number; title: string; change: (delta: number) => void;
}) {
  return (
    <div className="flex">
      <button type="button" className={icon} aria-label={`Выше — ${title}`} disabled={index === 0} onClick={() => change(-1)}>
        <ArrowUp size={17} />
      </button>
      <button type="button" className={icon} aria-label={`Ниже — ${title}`} disabled={index === length - 1} onClick={() => change(1)}>
        <ArrowDown size={17} />
      </button>
    </div>
  );
}

export function MobileHomeEditor({ siteOrigin, value, onChange, disabled }: {
  siteOrigin: string;
  value: MobileHomeSettings; onChange: (home: MobileHomeSettings) => void; disabled: boolean;
}) {
  const [copyMessage, setCopyMessage] = useState("");
  const appLink = siteOrigin ? new URL(APP_INSTALL_PATH, siteOrigin).href : "";
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(appLink);
      setCopyMessage("Ссылка скопирована");
    } catch {
      setCopyMessage("Выделите ссылку и скопируйте её вручную.");
    }
  };
  const [categories, setCategories] = useState<AdminCategoryListItemResponse[]>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const { sections, collection_ids: ids, account_tiles: tiles, support_topics: topics } = value;
  const update = (patch: Partial<MobileHomeSettings>) => onChange({ ...value, ...patch });
  const load = async () => {
    if (categories || loading) return;
    setLoading(true);
    setFailed(false);
    try {
      const rows = await adminCategoryApi.getAll(getStoredAdminAccessToken());
      setCategories(rows.filter(row => row.is_active && !row.is_deleted));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <fieldset id="store-mobile" tabIndex={-1} className="mt-6 scroll-mt-24 min-w-0 rounded-xl border border-slate-200 p-4" disabled={disabled}>
      <legend className="px-1 text-sm font-bold">Мобильное приложение</legend>
      <section className="mb-5 space-y-3 rounded-xl bg-slate-50 p-4">
        <h3 className="font-semibold">Ссылка для установки приложения</h3>
        <p className="text-sm text-slate-600">
          Покупатели делятся одной ссылкой из профиля. На iPhone откроется App Store, на Android — Google Play.
          На компьютере появится QR-код. Если поле пустое, предложим установку через браузер.
        </p>
        <div className="grid gap-3 lg:grid-cols-2">
          {([
            ["app_store_url", "ios", "App Store", "apps.apple.com"],
            ["google_play_url", "android", "Google Play", "play.google.com"],
          ] as const).map(([field, platform, label, host]) => (
            <label key={field} className="min-w-0 text-sm font-medium">
              {label}
              <input type="url" inputMode="url" autoCapitalize="none" spellCheck={false} maxLength={2048}
                className={control} placeholder={`https://${host}/…`} value={value[field] ?? ""}
                onChange={event => {
                  const input = event.currentTarget;
                  const url = input.value.trim();
                  input.setCustomValidity(!url || storeListing(platform, url) ? "" : `Укажите ссылку на приложение с сайта ${host}`);
                  update({ [field]: url || null });
                }} />
            </label>
          ))}
        </div>
        {appLink && (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <a className="min-w-0 select-all break-all text-emerald-800 underline" href={appLink} target="_blank" rel="noopener noreferrer">{appLink}</a>
            <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 font-semibold" onClick={copyLink}>
              <Copy size={16} aria-hidden="true" />Копировать ссылку
            </button>
            <span role="status">{copyMessage}</span>
          </div>
        )}
        <p className="text-xs text-slate-600">После сохранения новые адреса сразу действуют и для ранее отправленных ссылок.</p>
      </section>
      <p className="text-sm text-slate-600">Изображения и ссылки меняются в разделе «Баннеры».</p>
      <label className="my-4 flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" className="size-4 accent-emerald-700" checked={value.show_banner}
          onChange={e => update({ show_banner: e.target.checked })} />
        Большой баннер вверху
      </label>
      <div className="mb-5 space-y-3 rounded-lg bg-slate-50 p-3">
        <h3 className="text-sm font-bold">Поиск магазинов</h3>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-emerald-700" checked={value.store_map_enabled ?? false}
            onChange={e => update({ store_map_enabled: e.target.checked })} />
          Показывать карту OpenStreetMap
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-emerald-700" checked={value.nearby_stores_enabled ?? false}
            onChange={e => update({ nearby_stores_enabled: e.target.checked })} />
          Разрешить поиск ближайших магазинов
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-emerald-700" checked={Boolean(value.store_map_enabled && value.nearby_stores_enabled && (value.store_routes_enabled ?? true))}
            disabled={!value.store_map_enabled || !value.nearby_stores_enabled} onChange={(e) => update({ store_routes_enabled: e.target.checked })} />
          Строить маршруты к магазинам на карте
        </label>
        <p className="text-xs text-slate-600">{!value.store_map_enabled || !value.nearby_stores_enabled
          ? "Для маршрутов включите карту и поиск ближайших магазинов."
          : "Покупатель сможет выбрать путь пешком или на машине. Пока маршрут открыт, приложение передаёт геопозицию на сервер. Без доступа к ней откроется карточка магазина."}</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="min-w-0">
          <h3 className="mb-2 text-sm font-bold">Порядок разделов</h3>
          {[...sections, ...(Object.keys(titles) as HomeSection[]).filter(key => !sections.includes(key))].map((key, index) => {
            const enabled = sections.includes(key);
            return (
              <div key={key} className="flex min-h-11 items-center gap-2 border-b border-slate-100">
                <label className="flex min-w-0 flex-1 items-center gap-2 py-2 text-sm">
                  <input type="checkbox" className="size-4 shrink-0 accent-emerald-700" checked={enabled}
                    disabled={enabled && sections.length === 1}
                    onChange={() => update({ sections: enabled ? sections.filter(s => s !== key) : [...sections, key] })} />
                  {titles[key]}
                </label>
                {enabled && <Arrows title={titles[key]} index={index} length={sections.length}
                  change={by => update({ sections: move(sections, index, by) })} />}
              </div>
            );
          })}
          <p className="mt-2 text-xs text-slate-500">Оставьте хотя бы один раздел. Пустые полки автоматически скрываются.</p>
        </div>
        <div className="min-w-0 space-y-3">
          {(["collections", "discounts", "popular"] as const).map(key => {
            const field = `${key}_title` as const;
            return (
              <label key={field} className="block text-sm font-medium">
                {titles[key]}
                <input className={control} required maxLength={40} pattern=".*\S.*" value={value[field]}
                  onChange={e => update({ [field]: e.target.value })} />
              </label>
            );
          })}
          <label className="block text-sm font-medium">
            Длительность истории в секундах
            <input className={control} required type="number" min={3} max={60} value={value.story_seconds || ""}
              onChange={e => update({ story_seconds: Number(e.target.value) })} />
          </label>
          <label className="block text-sm font-medium">
            Товаров на полке
            <input className={control} required type="number" min={1} max={24} value={value.shelf_limit || ""}
              onChange={e => update({ shelf_limit: Number(e.target.value) })} />
          </label>
        </div>
      </div>
      {tiles && (
        <section className="mt-5 border-t border-slate-200 pt-4">
          <h3 className="text-sm font-bold">Быстрые кнопки в профиле и на главной</h3>
          <p className="mt-1 text-xs text-slate-600">Выберите до трёх кнопок. Бонусы и купоны скрываются, когда соответствующая программа выключена. Порядок разделов выше влияет только на главную.</p>
          {[...tiles, ...(Object.keys(tileNames) as Tile[]).filter(key => !tiles.includes(key))].map((key, index) => {
            const active = tiles.includes(key);
            return (
              <div key={key} className="flex min-h-11 items-center gap-2">
                <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4 shrink-0 accent-emerald-700" checked={active}
                    disabled={active ? tiles.length === 1 : tiles.length >= 3}
                    onChange={() => update({ account_tiles: active ? tiles.filter(item => item !== key) : [...tiles, key] })} />
                  {tileNames[key]}
                </label>
                {active && <Arrows title={tileNames[key]} index={index} length={tiles.length}
                  change={by => update({ account_tiles: move(tiles, index, by) })} />}
              </div>
            );
          })}
        </section>
      )}
      {topics && (
        <section className="mt-5 space-y-2 border-t border-slate-200 pt-4">
          <h3 className="text-sm font-bold">Темы обращений в приложении</h3>
          <p className="text-xs text-slate-600">От 1 до 12 тем, по 2–60 символов. Существующие обращения сохранят исходные названия.</p>
          {topics.map((topic, index) => (
            <div className="flex flex-wrap items-center gap-1" key={index}>
              <input aria-label={`Тема ${index + 1}`} required minLength={2} maxLength={60}
                className={`${control} min-w-32 flex-1`} value={topic}
                onChange={e => update({ support_topics: topics.map((v, i) => i === index ? e.target.value : v) })} />
              <Arrows title={topic} index={index} length={topics.length}
                change={by => update({ support_topics: move(topics, index, by) })} />
              <button type="button" className={icon} disabled={topics.length === 1} aria-label={`Удалить тему ${index + 1}`}
                onClick={() => update({ support_topics: topics.filter((_, i) => i !== index) })}><X size={17} /></button>
            </div>
          ))}
          <button type="button" className="min-h-11 text-sm font-medium text-emerald-800 disabled:opacity-40"
            disabled={topics.length >= 12} onClick={() => update({ support_topics: [...topics, ""] })}>Добавить тему</button>
        </section>
      )}
      {value.cart_shelf !== undefined && value.empty_cart_shelf !== undefined && (
        <section className="mt-5 border-t border-slate-200 pt-4">
          <h3 className="text-sm font-bold">Рекомендации в корзине</h3>
          <p className="mt-1 text-xs text-slate-600">Покажем доступные в выбранном магазине товары, которых ещё нет в корзине. Количество задаётся в поле «Товаров на полке».</p>
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            {(["empty_cart_shelf", "cart_shelf"] as const).map(key => {
              const field = `${key}_title` as const;
              return (
                <fieldset key={key} className="min-w-0 space-y-3 rounded-lg bg-slate-50 p-3">
                  <legend className="float-left w-full text-sm font-bold">{key === "cart_shelf" ? "В корзине есть товары" : "Пустая корзина"}</legend>
                  <label className="block clear-both pt-2 text-sm font-medium">
                    Какие товары показать
                    <select className={control} value={value[key]}
                      onChange={e => update({ [key]: e.target.value })}>
                      <option value="discounts">Со скидкой</option>
                      <option value="popular">Популярные</option>
                      <option value="off">Скрыть подборку</option>
                    </select>
                  </label>
                  {value[key] !== "off" && (
                    <label className="block text-sm font-medium">
                      Заголовок подборки
                      <input className={control} required maxLength={40} pattern=".*\S.*" value={value[field]}
                        onChange={e => update({ [field]: e.target.value })} />
                    </label>
                  )}
                </fieldset>
              );
            })}
          </div>
        </section>
      )}
      <details className="mt-4 border-t border-slate-200 pt-4" onToggle={e => { if (e.currentTarget.open) void load(); }}>
        <summary className="cursor-pointer text-sm font-bold">Категории в подборках · {ids.length || "Автоматически"}</summary>
        <p className="my-2 text-xs text-slate-600">Выберите до 24 категорий. Покупатель увидит только те, где есть товары в его магазине. Если ничего не выбрать, приложение покажет до 10 доступных категорий по порядку каталога.</p>
        {failed && <button type="button" className="py-2 text-sm text-red-700" onClick={load}>Не удалось загрузить категории. Повторить</button>}
        {loading && <p role="status">Загрузка категорий…</p>}
        {categories && (
          <select aria-label="Добавить категорию в подборки" className={control} value="" disabled={ids.length >= 24}
            onChange={e => { if (e.target.value) update({ collection_ids: [...ids, Number(e.target.value)] }); }}>
            <option value="">Добавить категорию</option>
            {categories.filter(row => !ids.includes(row.id)).map(row => <option key={row.id} value={row.id}>{row.name} · № {row.id}</option>)}
          </select>
        )}
        {ids.map((id, index) => {
          const title = categories?.find(row => row.id === id)?.name ?? (categories ? `Недоступна · № ${id}` : `Категория № ${id}`);
          return (
            <div key={id} className="flex items-center border-b border-slate-100 py-1 text-sm">
              <span className="min-w-0 flex-1 break-words">{title}</span>
              <Arrows title={title} index={index} length={ids.length} change={by => update({ collection_ids: move(ids, index, by) })} />
              <button type="button" aria-label={`Убрать — ${title}`} className={icon}
                onClick={() => update({ collection_ids: ids.filter(n => n !== id) })}><X size={17} /></button>
            </div>
          );
        })}
      </details>
    </fieldset>
  );
}
