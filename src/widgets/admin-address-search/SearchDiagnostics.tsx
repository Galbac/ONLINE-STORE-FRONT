import { useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { addressLine } from "@/features/address-search";
import { getAdminErrorMessage } from "@/shared/api";
import { checkProviders, names, providers, type Check, type CheckQuery, type Overview, type Provider, type Status } from "./api";
import { button, caption, dateTime, field, heading, hint, iconButton, panel } from "./presentation";

const labels = {
  ok: "Доступен", hint: "Уточнить на карте", filtered: "Все варианты отклонены",
  empty: "Провайдер не вернул адресов", timeout: "Время вышло", limit: "Лимит запросов",
  error: "Ошибка", unconfigured: "Не подключён",
};
const controlAddress = "Кизляр, улица Победы, дом 87А";

function Badge({ status }: { status: Status | null }) {
  const color = status === "ok" ? "bg-accent-primary text-white"
    : status === "empty" || status === "hint" || status === "filtered" ? "bg-amber-100 text-amber-900"
    : !status || status === "unconfigured" ? "bg-slate-100 text-text-secondary" : "bg-rose-100 text-rose-800";
  return <span className={"inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold " + color}>
    {status ? labels[status] : "Не проверен"}
  </span>;
}

type Props = {
  checking: Provider | "form" | null;
  setChecking: (target: Provider | "form" | null) => void;
  overview: Overview;
  canUpdate: boolean;
  refreshing: boolean;
  refresh: () => Promise<void>;
};

export function SearchDiagnostics({ checking, setChecking, overview, canUpdate, refreshing, refresh }: Props) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<CheckQuery["kind"]>("address");
  const [provider, setProvider] = useState<Provider | null>(null);
  const [results, setResults] = useState<Check[]>([]);
  const [error, setError] = useState("");
  const test = async (target: Provider | "form") => {
    if (checking || refreshing) return;
    setChecking(target);
    setError("");
    try {
      const data = await checkProviders(target === "form"
        ? { query: query.trim(), provider, kind }
        : { query: controlAddress, provider: target, kind: "address" });
      if (target === "form") setResults(data.sort((a, b) => providers.indexOf(a.provider) - providers.indexOf(b.provider)));
      await refresh();
    } catch (reason) {
      setError(getAdminErrorMessage(reason, "Не удалось проверить адрес."));
    } finally {
      setChecking(null);
    }
  };

  return <>
    {canUpdate && <section className={panel + " @container"}>
      <h2 className={heading}>Проверка поиска адресов</h2>
      <form className="mt-5 grid gap-4 @lg:grid-cols-2 @3xl:grid-cols-[12rem_8rem_1fr_auto]"
        onSubmit={e => { e.preventDefault(); void test("form"); }}>
        <label className="relative min-w-0">
          <span className={caption}>Режим проверки</span>
          <select disabled={!!checking} className={field} value={provider ?? ""}
            onChange={e => { setProvider(providers.find(id => id === e.target.value) ?? null); setResults([]); }}>
            <option value="">Все провайдеры</option>
            {providers.map(id => <option value={id} key={id}>{names[id]}</option>)}
          </select>
        </label>
        <label className="relative min-w-0">
          <span className={caption}>Что искать</span>
          <select disabled={!!checking} className={field} value={kind}
            onChange={e => { setKind(e.target.value === "city" ? "city" : "address"); setResults([]); }}>
            <option value="address">Адрес</option>
            <option value="city">Город</option>
          </select>
        </label>
        <label className="relative min-w-0">
          <span className={caption}>{kind === "city" ? "Город" : "Адрес"}</span>
          <input className={field} value={query} maxLength={200} disabled={!!checking} placeholder={kind === "city" ? "Название города" : "Город, улица, дом"}
            onChange={e => { setQuery(e.target.value); setResults([]); }} />
        </label>
        <button className={button} disabled={!!checking || refreshing || query.trim().length < 3}>
          <Search size={16} />{checking === "form" ? "Проверяем…" : "Проверить"}
        </button>
      </form>
      <div aria-live="polite" aria-busy={checking === "form"} className="mt-4 divide-y divide-border border-t border-border empty:hidden">
        {results.map(result => <div key={result.provider} className="py-4 text-sm last:pb-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <strong className="font-semibold">{names[result.provider]}</strong>
            <Badge status={result.status} />
            {result.elapsed_ms > 0 && <span className="text-xs text-text-muted tabular-nums">{result.elapsed_ms} мс</span>}
            {!!result.candidates?.length && <span className="text-xs text-text-muted">
              Получено {result.candidates.length} · В выдаче {result.items.length}
            </span>}
            {result.provider === "photon" && !!(result.candidates?.length || result.items.length) && <a className="ml-auto text-xs text-text-muted underline underline-offset-2" href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>}
          </div>
          {!!result.candidates?.length && <details className="mt-3" open={result.status !== "ok"}>
            <summary className="cursor-pointer font-medium">Ответ провайдера и причины отбора</summary>
            <ul className="mt-2 divide-y divide-border">
              {result.candidates.map((candidate, i) => <li key={i} className="break-words py-2">
                <span className={candidate.decision === "accepted" ? "text-emerald-700" :
                  candidate.decision === "hint" ? "text-amber-800" : "text-rose-700"}>
                  {{ accepted: "Принят", rejected: "Отклонён", hint: "Подсказка" }[candidate.decision]}
                </span> · {candidate.title}
                {candidate.reason && <p className="mt-1 text-xs text-text-secondary">{candidate.reason}</p>}
              </li>)}
            </ul>
          </details>}
          <ul className="mt-2 list-disc space-y-1 pl-5 text-text-secondary marker:text-slate-400 empty:hidden">
            {result.items.map((item, i) => <li className="break-words" key={i}>{[item.parent_city, item.city, addressLine(item)].filter(Boolean).join(", ")}</li>)}
          </ul>
        </div>)}
      </div>
    </section>}
    {error && <p role="alert" className="text-sm text-error">{error}</p>}
    <section className={panel + " @container"}>
      <h2 className={heading}>Статус провайдеров</h2>
      <p className={hint + " mt-1"}>Последняя проверка каждого сервиса.{canUpdate && " Кнопка обновления проверяет адрес «" + controlAddress + "»."}</p>
      <div className="mt-3 divide-y divide-border">
        {providers.map(id => {
          const state = overview.providers[id];
          return <div key={id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 py-3 text-sm last:pb-0 @2xl:grid-cols-[12rem_auto_1fr_auto]">
            <div><h3 className="font-semibold">{names[id]}</h3>
              {state.measured > 0 && <p className="mt-1 text-xs text-text-secondary">
                С подсказками {Math.round(state.successful * 100 / state.measured)}% · {state.average_ms} мс · Отклонено {state.rejected}
              </p>}</div>
            <div className="justify-self-start"><Badge status={state.configured ? state.status : "unconfigured"} /></div>
            <span className="col-start-1 text-xs text-text-secondary tabular-nums @2xl:col-start-auto @2xl:text-right">
              {state.checked_at && state.configured ? <>
                {state.elapsed_ms != null && state.elapsed_ms > 0 && state.elapsed_ms + " мс · "}
                {dateTime(state.checked_at)} МСК
              </> : "Проверок пока нет"}
            </span>
            {canUpdate && <button className={iconButton + " col-start-2 row-span-3 row-start-1 @2xl:col-start-auto @2xl:row-span-1 @2xl:row-start-auto"}
              disabled={!!checking || refreshing || !state.configured} onClick={() => test(id)} aria-label={"Проверить " + names[id]}>
              <RefreshCw size={16} className={checking === id ? "motion-safe:animate-spin" : ""} />
            </button>}
          </div>;
        })}
      </div>
    </section>
  </>;
}
