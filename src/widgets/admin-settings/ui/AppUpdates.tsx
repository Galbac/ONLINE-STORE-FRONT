"use client";

import { ReadySubmit } from "@/shared/ui/ReadySubmit";
import { useEffect, useRef, useState } from "react";
import { Smartphone } from "lucide-react";
import { adminSettingsApi, type AppPolicy, type AppRelease } from "@/entities/admin-settings";
import { getAdminErrorMessage } from "@/shared/api";
import { useUnsavedChanges } from "@/shared/lib/useUnsavedChanges";
import { confirmAction } from "@/shared/ui/action-dialog";
import { AdminSection } from "@/shared/ui/AdminSection";

const markets = { app_store: "App Store", google_play: "Google Play", rustore: "RuStore" };
const links = {
  app_store: "https://apps.apple.com/ru/app/id…",
  google_play: "https://play.google.com/store/apps/details?id=ru.pobeda.pobeda",
  rustore: "https://www.rustore.ru/catalog/app/ru.pobeda.pobeda",
};
const input = "mt-1.5 block min-h-11 w-full min-w-0 rounded-xl border border-border bg-bg-secondary px-3 py-2 text-base font-normal text-text-primary";
const button = "min-h-11 rounded-xl border border-border px-4 text-sm font-semibold disabled:opacity-50";

function Statistics({ release }: { release: AppRelease }) {
  const { stats, policy } = release;
  const total = (key: "installations" | "users" | "upgraded" | "clicks") =>
    stats.reduce((sum, row) => sum + row[key], 0);
  const build = policy.build;
  const old = build && stats.reduce((sum, row) => sum + (row.build < build ? row.installations : 0), 0);
  return (
    <section className="space-y-3" aria-label="Статистика версий">
      <h3 className="font-bold">Статистика {markets[release.store]}</h3>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {Object.entries({
          "Установки": total("installations"), "Аккаунты": total("users"),
          "Актуальные": old === null ? "—" : total("installations") - old,
          "Старые": old ?? "—", "Обновились": total("upgraded"), "Нажатия": total("clicks"),
        }).map(([title, count]) => <div key={title} className="rounded-xl bg-bg-secondary p-3">
          <dt className="text-xs text-text-secondary">{title}</dt>
          <dd className="mt-1 text-xl font-bold">{count}</dd>
        </div>)}
      </dl>
      {stats.length > 0 && <div className="max-h-64 overflow-auto">
        <table className="w-full text-left text-sm">
          <thead><tr><th>Версия</th><th>Сборка</th><th>Установки</th><th>Аккаунты</th></tr></thead>
          <tbody>{stats.map(row => <tr key={row.version + "-" + row.build} className="border-t border-border">
            <td className="py-2">{row.version}</td><td>{row.build}</td><td>{row.installations}</td><td>{row.users}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      <p className="text-xs text-text-secondary">
        Последняя проверка каждого устройства. Аккаунт учитывается один раз на магазин.
        «Обновились» — установки, где номер сборки вырос с первой проверки. Нажатия считаются за всё время.
      </p>
    </section>
  );
}

export function AppUpdates() {
  const [items, setItems] = useState<AppRelease[]>([]);
  const [index, setIndex] = useState(0);
  const [editingBuild, setEditingBuild] = useState(false);
  const [draft, setDraft] = useState<AppPolicy | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const release = items[index];
  const policy = draft ?? release?.policy;
  const force = policy?.enabled && policy.mandatory;

  async function load() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      setItems((await adminSettingsApi.releases()).items);
      setDraft(null);
    } catch (e) {
      setError(getAdminErrorMessage(e, "Не удалось получить правила обновлений."));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { void load(); }, []);

  async function select(next: number | null) {
    if (busy || next === index) return;
    if (draft && !await confirmAction("Отменить несохранённые изменения правил?", { accept: "Отменить изменения" })) return;
    if (next === null) return load();
    setMessage("");
    setError("");
    setDraft(null);
    setIndex(next);
  }

  function edit(fields: Partial<AppPolicy>) {
    if (!policy) return;
    setDraft({ ...policy, ...fields });
    setMessage("");
    setError("");
  }

  useUnsavedChanges(Boolean(draft), save);

  async function save() {
    if (!release || !draft || busy || !form.current?.reportValidity()) return false;
    if (!draft.title.trim() || !draft.description.trim()) {
      setError("Заполните заголовок и описание.");
      return false;
    }
    if (draft.minimum && draft.build && draft.minimum > draft.build) {
      setError("Минимальная сборка выше актуальной.");
      return false;
    }
    const name = markets[release.store];
    if (force && !await confirmAction(
      "Сборка " + draft.build + " уже доступна всем в " + name +
      "?\nПосле начала ограничения пользователи со сборкой ниже " + draft.minimum + " не смогут продолжить покупки без обновления.",
      { accept: "Подтверждаю доступность" },
    )) return false;
    setBusy(true);
    setError("");
    try {
      const result = await adminSettingsApi.saveRelease(release.store, {
        revision: release.revision, policy: draft,
        ...(force && draft.build ? { confirmed_build: draft.build } : {}),
      });
      setItems(result.items);
      setDraft(null);
      setMessage("Правила для " + name + " сохранены.");
      return true;
    } catch (e) {
      setError(getAdminErrorMessage(e, "Не удалось сохранить правила."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shift-settings mt-4">
      <AdminSection id="settings-updates" title="Обновления приложения" icon={Smartphone}>
        <div className="min-w-0 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {release && <span className="text-sm font-semibold text-text-secondary">
              {markets[release.store]} · {!release.policy.enabled ? "Выключено" :
                release.policy.mandatory ? "Обязательно ниже сборки " + release.policy.minimum : "По желанию"}
            </span>}
            <button type="button" className={button} disabled={busy} onClick={() => void select(null)}>
              {busy ? "Загрузка…" : "Обновить данные"}
            </button>
          </div>
          {release && policy && <>
            <div className="flex flex-wrap gap-2">
              {items.map(({ store }, i) => <button key={store} type="button" disabled={busy}
                className={button + " aria-pressed:bg-accent-primary aria-pressed:text-accent-contrast"}
                aria-pressed={i === index} onClick={() => void select(i)}>{markets[store]}</button>)}
            </div>
            <Statistics release={release} />
            <form ref={form} onSubmit={event => { event.preventDefault(); void save(); }} className="space-y-4">
              <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm font-medium">
                <legend className="text-base font-bold">Правила для {markets[release.store]}</legend>
                <label className="flex items-center gap-2"><input type="checkbox" checked={policy.enabled}
                  onChange={e => edit({ enabled: e.target.checked })} />Включить правила</label>
                <div className="grid min-w-0 gap-4 md:grid-cols-3">
                  <label>Актуальная версия<input className={input} value={policy.version ?? ""} required={policy.enabled}
                    placeholder="1.2.0" pattern="[0-9]+[.][0-9]+[.][0-9]+" maxLength={32}
                    onChange={e => edit({ version: e.target.value || null })} /></label>
                  {(["build", "minimum"] as const).map(key =>
                    <label key={key}>{key === "build" ? "Актуальная сборка" : "Минимальная сборка"}
                      <input type="number" className={input} min={1} max={2100000000}
                        onFocus={() => setEditingBuild(true)} onBlur={() => setEditingBuild(false)}
                        required={key === "build" ? policy.enabled : force} value={policy[key] ?? ""}
                        onChange={e => edit({ [key]: e.target.value ? Number(e.target.value) : null })} />
                    </label>)}
                </div>
                <label className="block">Ссылка на приложение в {markets[release.store]}
                  <input className={input} type="url" placeholder={links[release.store]} maxLength={512}
                    required={policy.enabled} value={policy.url} onChange={e => edit({ url: e.target.value.trim() })} />
                </label>
                <div className="rounded-xl border border-border p-4">
                  <label className="flex items-center gap-2 font-bold">
                    <input type="checkbox" checked={policy.mandatory}
                      onChange={e => edit({ mandatory: e.target.checked })} />Обязательное обновление
                  </label>
                  <p className="my-2 text-text-secondary">
                    Включайте только после полной публикации. Ограничение действует ниже минимальной сборки.
                    Для остальных старых версий обновление можно отложить.
                  </p>
                  <div className="grid min-w-0 gap-3 md:grid-cols-2">
                    <label className="min-w-0">Начало (МСК), пусто — сразу
                      <input className={input} type="datetime-local"
                        value={policy.mandatory_from ? new Date(Date.parse(policy.mandatory_from) + 10800000).toISOString().slice(0, 16) : ""}
                        onChange={e => edit({ mandatory_from: e.target.value ? e.target.value + "+03:00" : null })} />
                    </label>
                    <label>Телефон поддержки<input className={input} type="tel" required={force} placeholder="+7…"
                      pattern="[+][1-9][0-9]{6,14}" value={policy.support_phone}
                      onChange={e => edit({ support_phone: e.target.value.replace(/[ ()-]/g, "") })} /></label>
                  </div>
                </div>
                <label className="block">Заголовок<input className={input} required maxLength={90} value={policy.title}
                  onChange={e => edit({ title: e.target.value })} /></label>
                {(["description", "changes"] as const).map(key =>
                  <label key={key} className="block">{key === "changes" ? "Что нового" : "Описание"}
                    <textarea className={input} rows={3} maxLength={key === "changes" ? 2000 : 600}
                      required={key === "description"} value={policy[key]} onChange={e => edit({ [key]: e.target.value })} />
                  </label>)}
              </fieldset>
              {!editingBuild && !!(policy.minimum && policy.build && policy.minimum > policy.build) && (
                <p role="alert" className="text-sm text-red-700">Минимальная сборка выше актуальной.</p>
              )}
              <ReadySubmit type="submit" className={button + " bg-accent-primary text-accent-contrast"} disabled={busy || !draft || !!(draft.minimum && draft.build && draft.minimum > draft.build)}>
                Сохранить правила
              </ReadySubmit>
            </form>
          </>}
          {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
          {message && <p role="status" className="text-sm font-medium text-text-primary">{message}</p>}
        </div>
      </AdminSection>
    </div>
  );
}
