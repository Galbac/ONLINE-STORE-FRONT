"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { useUnsavedChanges } from "@/shared/lib/useUnsavedChanges";
import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import { ArrowRight, Bell, ImageOff, ImagePlus, MessageCircle, RefreshCw, X } from "lucide-react";
import {
  adminNotificationApi as api,
  type PushDashboard,
  type PushCampaign,
  type PushOptions,
} from "@/entities/admin-notification";
import { adminProductApi, type AdminProductListItemResponse } from "@/entities/admin-product";
import { adminUploadApi, MediaPicker } from "@/entities/admin-upload";
import { AdminApiError, getAdminErrorMessage } from "@/shared/api";
import { confirmAction } from "@/shared/ui/action-dialog";
import { Thumbnail } from "@/shared/ui/thumbnail/Thumbnail";

const labels = {
  prices: "Снижение цены в избранном",
  stock: "Поступление товара по подписке",
  loyalty: "Начисление и списание баллов",
  support: "Вопросы покупателей и ответы поддержки",
  coupons: "Новые купоны",
};
const field = "border-border bg-bg-primary mt-1 block w-full rounded-lg border px-3 py-2 text-base";
const button =
  "bg-accent-primary text-accent-contrast hover:bg-accent-hover rounded-lg px-4 py-3 text-sm font-bold disabled:opacity-50";
const outline =
  "border-border rounded-lg border px-4 py-3 text-sm font-semibold disabled:opacity-50";

function sameOptions(first: PushOptions, second: PushOptions) {
  return first.cart_minutes === second.cart_minutes &&
    (Object.keys(labels) as Array<keyof typeof labels>).every(key => first[key] === second[key]);
}

function ChatPushStatus({ stats }: { stats: PushDashboard }) {
  const { support_customers: buyers, support_staff: staff, support_global_staff: unrestricted } = stats;
  const enabled = stats.options.support && (stats.fcm || stats.web);
  const showCounts = enabled && buyers !== undefined && staff !== undefined;
  const issues: string[] = [];
  if (!stats.options.support) {
    issues.push("Пуши отключены в правилах. Включите «Вопросы покупателей и ответы поддержки» и сохраните настройки.");
  } else if (!enabled) {
    issues.push("Каналы отправки не настроены. На сервере нужно подключить мобильные пуши или Web Push.");
  } else if (showCounts && !buyers && !staff) {
    issues.push("Нет подписок у покупателей и сотрудников. Разрешите уведомления в приложении или на сайте.");
  } else if (showCounts) {
    if (!buyers) issues.push("Пока нет подписок у покупателей.");
    if (!staff) issues.push("Нет подписок у администраторов и менеджеров.");
    else if (unrestricted === 0) issues.push("Для вопросов без заказа нужна подписка администратора или менеджера с доступом ко всем магазинам.");
  }
  return (
    <section aria-label="Пуши о сообщениях" className="border-border space-y-2 rounded-2xl border p-4 text-sm">
      <h3 className="flex items-center gap-2 text-base font-bold">
        <MessageCircle size={19} aria-hidden className="text-accent-primary shrink-0" /> Пуши о сообщениях
      </h3>
      {showCounts && (
        <div className="flex flex-wrap gap-2 font-semibold">
          <span className="bg-bg-secondary rounded-full px-3 py-1">Покупатели · {buyers}</span>
          <span className="bg-bg-secondary rounded-full px-3 py-1">Сотрудники · {staff}</span>
        </div>
      )}
      {issues.length > 0 && <p className="font-medium text-amber-800">{issues.join(" ")}</p>}
      <p className="text-text-secondary">{issues.length
        ? "В открытом чате новые сообщения видны и без пушей."
        : "Покупатели получают ответы, администраторы и менеджеры — вопросы по доступным магазинам. По нажатию откроется нужный чат."}</p>
    </section>
  );
}

export function PushPanel() {
  const [stats, setStats] = useState<PushDashboard>();
  const [draft, setDraft] = useState<{ base: PushOptions; values: PushOptions } | null>(null);
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const request = useRef(0);
  const options = draft?.values ?? stats?.options;
  const hasUpdate = Boolean(draft && stats && !sameOptions(stats.options, draft.base));
  const refresh = useCallback(async () => {
    const id = ++request.current;
    try {
      const result = await api.getPush();
      if (request.current !== id) return;
      setStats(result);
      setError("");
    } catch (e) {
      if (request.current === id) setError(getAdminErrorMessage(e, "Не удалось получить данные о пушах"));
    }
  }, []);
  useLiveReload("staff-settings staff-account", () => void refresh());
  useEffect(() => {
    void refresh();
  }, [refresh]);

  function setOptions(next: PushOptions) {
    const base = draft?.base ?? stats?.options;
    if (!base) return;
    setSaveError("");
    setSaved(false);
    setDraft(sameOptions(base, next) ? null : { base, values: next });
  }

  async function saveRules() {
    if (!draft || hasUpdate || saving) return false;
    const minutes = draft.values.cart_minutes;
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 10080) {
      setSaveError("Укажите целое число минут от 0 до 10 080.");
      return false;
    }
    setSaving(true);
    try {
      const updated = await api.savePush(draft.values, draft.base);
      request.current++;
      setStats(current => current && { ...current, options: updated });
      setDraft(null);
      setSaveError("");
      setSaved(true);
      return true;
    } catch (e) {
      if (e instanceof AdminApiError && e.status === 409) void refresh();
      setSaveError(getAdminErrorMessage(e, "Не удалось сохранить настройки пушей"));
      return false;
    } finally {
      setSaving(false);
    }
  }
  useUnsavedChanges(Boolean(draft), saveRules);

  async function acceptUpdate() {
    if (!await confirmAction("Загрузить новые правила?\nНесохранённые изменения автоматических уведомлений будут потеряны.", {
      accept: "Загрузить", cancel: "К правкам",
    })) return;
    setDraft(null);
    setSaveError("");
    setSaved(false);
  }

  return (
    <section className="border-border bg-bg-primary shadow-soft space-y-5 rounded-lg border p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-xl font-bold">
          <Bell size={20} /> Push-уведомления
        </h2>
        <button type="button" className="p-3" aria-label="Обновить статистику" onClick={refresh}>
          <RefreshCw size={18} />
        </button>
      </div>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {stats && options && (
        <>
          <div className="bg-bg-secondary space-y-1 rounded-lg p-4 text-sm">
            <p>
              FCM {stats.fcm ? "настроен" : "не настроен"} · Web Push{" "}
              {stats.web ? "настроен" : "не настроен"}
            </p>
            <p>
              Разрешили уведомления · телефонов {stats.devices} · браузеров {stats.browsers}
            </p>
            <p>
              За сутки · принято сервисами {stats.sent} · в очереди {stats.pending} · ошибок{" "}
              {stats.failed}
            </p>
          </div>
          <ChatPushStatus stats={stats} />
          <div className="grid gap-6 lg:grid-cols-2">
            <form onSubmit={event => { event.preventDefault(); return saveRules(); }}>
              <fieldset disabled={saving} className="space-y-3">
                <legend className="mb-3 text-lg font-bold">Автоматические уведомления</legend>
                {(Object.keys(labels) as Array<keyof typeof labels>).map((name) => (
                  <label key={name} className="flex min-h-9 items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      className="size-5 accent-accent-primary"
                      checked={options[name]}
                      onChange={(e) => setOptions({ ...options, [name]: e.target.checked })}
                    />
                    {labels[name]}
                  </label>
                ))}
                <label className="block text-sm">
                  Напомнить о корзине через, мин
                  <input
                    className={field}
                    type="number"
                    min={0}
                    max={10080}
                    step={1}
                    required
                    value={Number.isNaN(options.cart_minutes) ? "" : options.cart_minutes}
                    onChange={(e) =>
                      setOptions({ ...options, cart_minutes: e.target.valueAsNumber })
                    }
                  />
                </label>
                <p className="text-text-secondary text-sm">
                  Отсчёт начинается заново при изменении корзины. Укажите 0, чтобы отключить
                  напоминания. Максимум 7 дней.
                </p>
                {hasUpdate ? (
                  <div role="alert" className="bg-bg-secondary space-y-3 rounded-xl p-4 text-sm font-medium">
                    <p>Правила изменились на другом устройстве. Ваши правки остались в форме.</p>
                    <button type="button" className={outline} onClick={() => void acceptUpdate()}>
                      Загрузить новые правила
                    </button>
                  </div>
                ) : saveError && <p role="alert" className="text-error text-sm font-medium">{saveError}</p>}
                <ReadySubmit type="submit" className={button} disabled={!draft || saving || hasUpdate}>
                  {saving ? "Сохраняем…" : "Сохранить настройки пушей"}
                </ReadySubmit>
                {saved && <p role="status">Настройки сохранены</p>}
              </fieldset>
            </form>
            <Campaign stats={stats} refresh={refresh} />
          </div>
        </>
      )}
    </section>
  );
}

const destinations: Record<PushCampaign["destination"], string> = {
  message: "Текст уведомления",
  home: "Главная",
  catalog: "Каталог",
  discounts: "Скидки",
  product: "Карточка товара",
  loyalty: "История бонусов",
  cart: "Корзина",
};

function Campaign({ stats, refresh }: { stats: PushDashboard; refresh: () => Promise<void> }) {
  const [destination, setDestination] = useState<PushCampaign["destination"]>("message");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [image, setImage] = useState("");
  const [uploading, setUploading] = useState(false);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<AdminProductListItemResponse[]>([]);
  const [product, setProduct] = useState<AdminProductListItemResponse>();
  const [result, setResult] = useState("");
  const [sending, setSending] = useState(false);
  const [searchState, setSearchState] = useState("");
  const request = useRef("");
  const busy = useRef(false);
  const photo = image.trim() || product?.preview_image_url;
  const [editing, setEditing] = useState<"title" | "body" | null>(null);
  const titleLength = Array.from(title).length;
  const bodyLength = Array.from(body).length;
  const disabled = sending || uploading || titleLength > 65 || bodyLength > 180 || (!stats.fcm && !stats.web) || !title.trim() || !body.trim()
    || (destination === "product" && !product);

  useEffect(() => {
    if (window.location.hash === "#campaign") {
      const form = document.getElementById("campaign");
      form?.focus({ preventScroll: true });
      form?.scrollIntoView({ block: "start" });
    }
  }, []);

  function chooseDestination(value: PushCampaign["destination"]) {
    setDestination(value);
    setProduct(undefined);
    setQuery("");
    setItems([]);
    setSearchState("");
    request.current = "";
    setResult("");
  }

  useEffect(() => {
    if (!query.trim()) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const response = await adminProductApi.getList({
          q: query.trim(),
          is_active: "true",
          limit: "5",
        });
        if (active) {
          setItems(response.items);
          setSearchState(response.items.length ? "" : "Нет подходящих товаров");
        }
      } catch (e) {
        if (active) setSearchState(getAdminErrorMessage(e, "Не удалось загрузить товары"));
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  async function upload(file?: File) {
    if (!file) return;
    if (file.size > 1048576) {
      setResult("Для пуша выберите фотографию до 1 МБ");
      return;
    }
    setUploading(true);
    setResult("");
    try {
      const uploaded = await adminUploadApi.uploadImage({ file, entity_type: "banner" });
      setImage(uploaded.url);
      request.current = "";
    } catch (e) {
      setResult(getAdminErrorMessage(e, "Не удалось загрузить фото"));
    } finally {
      setUploading(false);
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || disabled || !title.trim() || !body.trim()) return;
    const form = event.currentTarget;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const test = submitter?.getAttribute("value") !== "campaign";
    if (!test && !stats.audience) return;
    if (
      !test &&
      !(await confirmAction(
        "Отправить «" + title.trim() + "» сейчас?\n" + body.trim()
        + "\nПолучателей с согласием — " + stats.customers + ". Устройств — " + stats.audience
        + ".\nПо нажатию откроется «" + (product?.name || destinations[destination]) + "».",
      ))
    )
      return;
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setResult("");
    try {
      request.current ||= crypto.randomUUID();
      const response = await api.sendPush(
        {
          request_id: request.current,
          title: title.trim(),
          body: body.trim(),
          image: image.trim() || null,
          destination,
          product_id: product?.id ?? null,
        },
        test ? "test" : "campaign",
      );
      setResult(
        response.queued
          ? "Добавлено в очередь устройств — " + response.queued
          : "Новых отправок нет. Проверьте подписки и повторные запросы.",
      );
      if (test) request.current = "";
      if (!test && response.queued) {
        form.reset();
        setTitle("");
        setBody("");
        setImage("");
        setProduct(undefined);
        setDestination("message");
        request.current = "";
      }
      await refresh();
    } catch (e) {
      setResult(getAdminErrorMessage(e, "Не удалось поставить уведомление в очередь"));
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  return (
    <form
      id="campaign"
      tabIndex={-1}
      aria-labelledby="campaign-title"
      className="min-w-0 rounded-xl"
      onSubmit={send}
      onChange={() => {
        request.current = "";
        setResult("");
      }}
    >
      <fieldset disabled={sending || uploading} className="min-w-0 space-y-3 text-sm">
        <legend id="campaign-title" className="mb-1 text-lg font-bold">Рассылка покупателям</legend>
        <p className="text-text-secondary">
          Только с согласия на рассылку. Покупателей — {stats.customers}, устройств — {stats.audience}.
        </p>
        <label className="block">
          Заголовок
          <input
            required
            onFocus={() => setEditing("title")}
            onBlur={() => setEditing(null)}
            aria-invalid={editing !== "title" && titleLength > 65}
            className={field}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-describedby="push-title-length"
          />
        </label>
        <p id="push-title-length" className={editing !== "title" && titleLength > 65 ? "text-right text-xs text-rose-700" : "text-text-secondary text-right text-xs"}>
          {editing !== "title" && titleLength > 65 && "Сократите текст · "}{titleLength} / 65
        </p>
        <label className="block">
          Сообщение
          <textarea
            rows={4}
            required
            onFocus={() => setEditing("body")}
            onBlur={() => setEditing(null)}
            aria-invalid={editing !== "body" && bodyLength > 180}
            className={field}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            aria-describedby="push-body-length"
          />
        </label>
        <p id="push-body-length" className={editing !== "body" && bodyLength > 180 ? "text-right text-xs text-rose-700" : "text-text-secondary text-right text-xs"}>
          {editing !== "body" && bodyLength > 180 && "Сократите текст · "}{bodyLength} / 180
        </p>
        <label className="block">
          Куда перейти по нажатию
          <select className={field} value={destination} onChange={e => chooseDestination(e.target.value as PushCampaign["destination"])}>
            {Object.entries(destinations).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        {destination === "message" && (
          <p className="text-text-secondary">Текст сохранится в уведомлениях покупателя.</p>
        )}
        {destination === "product" && (product ? (
          <button
            type="button"
            className="flex w-full items-center justify-between gap-2 rounded-lg border p-3 text-left"
            aria-label={"Убрать товар " + product.name}
            onClick={() => {
              setProduct(undefined);
              request.current = "";
            }}
          >
            {product.name} <X size={18} />
          </button>
        ) : (
          <label className="block">
            Товар для перехода и фото
            <input
              type="search"
              required
              className={field}
              value={query}
              placeholder="Поиск по названию"
              onChange={(e) => {
                setQuery(e.target.value);
                setItems([]);
                setSearchState("Ищем…");
              }}
            />
          </label>
        ))}
        {query.trim() && (
          <div>
            <p role="status">{searchState}</p>
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                className="hover:bg-bg-secondary flex w-full items-center gap-2 rounded-lg p-2 text-left"
                onClick={() => {
                  setProduct(item);
                  setQuery("");
                  request.current = "";
                }}
              >
                <span className="size-10 shrink-0">
                  <Thumbnail src={item.preview_image_url} size={40} fit="contain">
                    <ImageOff size={20} />
                  </Thumbnail>
                </span>{" "}
                {item.name}
              </button>
            ))}
          </div>
        )}
        <label className="block">
          {product ? "Своя картинка вместо фото товара" : "Ссылка на изображение (необязательно)"}
          <input
            type="text"
            pattern="https://.+|/media/.+"
            maxLength={1000}
            placeholder="https://"
            className={field}
            value={image}
            onChange={(e) => setImage(e.target.value)}
          />
        </label>
        <label className="border-border text-accent-primary focus-within:ring-accent-primary flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed px-3 py-2 font-semibold focus-within:ring-2">
          <ImagePlus aria-hidden size={18} className="shrink-0" />
          {uploading ? "Загрузка…" : "Загрузить фотографию до 1 МБ"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void upload(file);
            }}
          />
        </label>
        <MediaPicker kind="image" label="Фото из медиатеки" disabled={sending || uploading} onSelect={(url, size) => {
          if (size > 1048576) return setResult("Для пуша выберите фотографию до 1 МБ");
          setResult("");
          setImage(url);
          request.current = "";
        }} />
        <div className="bg-bg-secondary flex items-start gap-3 rounded-2xl p-4" role="group" aria-label="Предпросмотр">
          <div className="min-w-0 flex-1 break-words">
            <p className="text-text-secondary mb-1 text-xs">Победа · Предпросмотр</p>
            <strong>{title.trim() || "Заголовок"}</strong>
            <p className="whitespace-pre-wrap">{body.trim() || "Сообщение"}</p>
            <p className="text-accent-primary mt-2 flex items-center gap-1 text-xs font-semibold">
              <ArrowRight aria-hidden size={15} className="shrink-0" />
              <span className="min-w-0">По нажатию · {product?.name || destinations[destination]}</span>
            </p>
          </div>
          {photo && (/^https:\/\/[^\s/]+/.test(photo) || /^\/[^/]/.test(photo)) && (
            <Image
              unoptimized
              referrerPolicy="no-referrer"
              alt="Фото для рассылки"
              className="size-16 rounded-lg object-cover"
              width={64}
              height={64}
              src={photo}
            />
          )}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <ReadySubmit type="submit" value="test" disabled={disabled} className={outline}>
            Проверить на себе
          </ReadySubmit>
          <ReadySubmit
            type="submit"
            value="campaign"
            disabled={disabled || !stats.audience}
            className={button}
          >
            Отправить рассылку
          </ReadySubmit>
        </div>
        {result && <p role="status" className="bg-bg-secondary rounded-xl px-4 py-3 font-semibold">{result}</p>}
      </fieldset>
    </form>
  );
}
