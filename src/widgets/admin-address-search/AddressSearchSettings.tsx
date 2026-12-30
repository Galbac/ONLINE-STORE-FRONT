"use client";

import { useState } from "react";
import { Globe, Map as MapIcon, Save, Settings } from "lucide-react";
import { getAdminErrorMessage } from "@/shared/api";
import { useUnsavedChanges } from "@/shared/lib/useUnsavedChanges";
import { DeliveryTabs } from "@/widgets/admin-delivery-settings";
import {
  channels, getOverview, names, providers, savePreferences, sections,
  type Channel, type Overview, type Provider, type Route,
} from "./api";
import { button, caption, chain, field, heading, hint, panel, shortName, switchProvider } from "./presentation";
import { AddressReviews } from "./AddressReviews";
import { SearchDiagnostics } from "./SearchDiagnostics";
import { SearchStatistics, SettingsHistory } from "./SearchStatistics";

type ChannelProps = {
  channel: Channel;
  route: Route;
  active: Route;
  states: Overview["providers"];
  disabled: boolean;
  update: (route: Route) => void;
};

function ChannelSettings({ channel, route, active, states, disabled, update }: ChannelProps) {
  const Icon = channel === "website" ? Globe : Settings;
  const current = chain(active).find(id => states[id].configured);
  const order = chain(route).filter(id => states[id].configured);
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <h2 className={heading + " flex items-center gap-2.5"} id={"channel-" + channel}>
        <span className="grid size-9 place-items-center rounded-xl bg-accent-light text-accent-primary"><Icon size={19} /></span>
        {channels[channel]}
      </h2>
      <fieldset aria-labelledby={"channel-" + channel} disabled={disabled} className={panel + " flex-1 rounded-3xl"}>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-text-secondary">Текущий геокодер</span>
          <span className={"inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold " +
            (current ? "bg-accent-light text-accent-primary" : "bg-amber-50 text-amber-800")}>
            <MapIcon size={16} />{current ? names[current] : "Ручной ввод"}
          </span>
        </div>
        <p className="mb-3 font-semibold">Основной провайдер</p>
        <div className="space-y-2">
          {providers.map(id => (
            <label key={id} className={"flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-4 py-2.5 text-sm font-medium has-disabled:cursor-default " +
              (route.primary === id ? "border-emerald-600 bg-accent-light text-emerald-800" : "border-border hover:border-emerald-300")}>
              <input type="radio" name={channel} value={id} checked={route.primary === id} className="size-4 shrink-0 accent-emerald-600"
                onChange={() => update(switchProvider(route, "primary", id))} />
              {names[id]}
              {!states[id].configured && <span className="ml-auto text-xs text-text-muted">Не подключён</span>}
            </label>
          ))}
        </div>
        <div className="mt-5 border-t border-border pt-4">
          <label className="flex min-h-9 w-fit cursor-pointer items-center gap-3 text-sm font-medium">
            <input type="checkbox" role="switch" className="peer sr-only" checked={route.automatic}
              onChange={e => update({ ...route, automatic: e.target.checked })} />
            <span aria-hidden className="flex h-5 w-9 shrink-0 items-center rounded-full bg-slate-300 p-0.5 after:size-4 after:rounded-full after:bg-white after:shadow-sm peer-checked:bg-accent-primary peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-600 peer-focus-visible:ring-offset-2 motion-safe:after:transition-transform" />
            Автоматическое переключение
          </label>
          {route.automatic && <div className="mt-4 grid gap-4">
            {(["first", "second"] as const).map(slot => (
              <label className="relative min-w-0" key={slot}>
                <span className={caption}>{slot === "first" ? "Первый резервный" : "Второй резервный"}</span>
                <select className={field} value={route[slot] ?? ""} disabled={slot === "second" && !route.first}
                  onChange={e => update(switchProvider(route, slot, providers.find(p => p === e.target.value) ?? null))}>
                  <option value="">Не использовать</option>
                  {providers.filter(id => id !== route.primary && (slot === "first" || route.second || id !== route.first)).map(id =>
                    <option value={id} key={id}>{names[id]}</option>)}
                </select>
              </label>
            ))}
          </div>}
          <p className={"mt-4 text-sm " + (order.length ? "text-text-secondary" : "text-amber-800")}>
            {order.length ? order.map(shortName).join(" → ") : "Нет подключённых сервисов. Доступен ручной ввод."}
          </p>
        </div>
      </fieldset>
    </section>
  );
}

export function AddressSearchSettings({ initial, canUpdate }: { initial: Overview; canUpdate: boolean }) {
  const [overview, setOverview] = useState(initial);
  const [saved, setSaved] = useState(initial.preferences);
  const [draft, setDraft] = useState(saved);
  const [days, setDays] = useState(1);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [checking, setChecking] = useState<Provider | "form" | null>(null);
  const [saveError, setSaveError] = useState("");
  const [loadError, setLoadError] = useState("");
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  const save = async () => {
    if (!dirty || saving || !canUpdate) return false;
    setSaving(true);
    setSaveError("");
    try {
      const response = await savePreferences(draft);
      setSaved(response);
      setDraft(response);
      return true;
    } catch (reason) {
      setSaveError(getAdminErrorMessage(reason, "Не удалось сохранить настройки поиска."));
      return false;
    } finally {
      setSaving(false);
    }
  };
  useUnsavedChanges(dirty, save);

  const refresh = async (period = days, quota = false) => {
    setRefreshing(true);
    setLoadError("");
    try {
      const data = await getOverview(period, undefined, quota);
      setDays(period);
      setOverview(data);
    } catch (reason) {
      setLoadError(getAdminErrorMessage(reason, "Ошибка обновления статистики."));
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 pb-8">
      <div className="shift-list-head">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Поиск адресов</h1>
      </div>
      <DeliveryTabs />
      <div className="@container">
        <div className="grid gap-5 @2xl:grid-cols-2">
          {sections.map(channel => <ChannelSettings key={channel} channel={channel} route={draft[channel]}
            active={saved[channel]} states={overview.providers} disabled={saving || !canUpdate}
            update={route => setDraft(prev => ({ ...prev, [channel]: route }))} />)}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-end gap-4">
          <p className={hint + " min-w-0 flex-[1_1_32rem]"}>
            Для города и улицы резерв подключается при ошибке, пустом ответе или задержке свыше 500 мс. Для дома сначала проверяем справочник, затем сравниваем ответы всех выбранных сервисов. При расхождении более 100 м просим уточнить точку.
          </p>
          {canUpdate && <button className={button + " w-full sm:w-40"} disabled={!dirty || saving} onClick={save}>
            <Save size={16} />{saving ? "Сохранение…" : "Сохранить"}
          </button>}
        </div>
        {saveError && <p role="alert" className="mt-3 text-sm text-error">{saveError}</p>}
      </div>
      <SearchDiagnostics checking={checking} setChecking={setChecking} overview={overview} canUpdate={canUpdate} refreshing={refreshing} refresh={refresh} />
      {loadError && <p role="alert" className="text-sm text-error">{loadError}</p>}
      {canUpdate && <AddressReviews />}
      <SearchStatistics overview={overview} days={days} refreshing={refreshing} checking={!!checking} refresh={refresh} />
      {canUpdate && <SettingsHistory key={JSON.stringify(saved)} />}
    </div>
  );
}
