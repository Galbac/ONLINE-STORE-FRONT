import { Fragment, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { channels, getHistory, sections, type Change, type Overview, type Provider } from "./api";
import { caption, changes, dateTime, field, heading, hint, iconButton, panel, shortName } from "./presentation";

const order: Provider[] = ["yandex", "dadata", "photon"];
const reasons: Record<string, string> = {
  slow: "Задержка", empty: "Нет подсказок", house: "Нет нужного дома", timeout: "Время вышло",
  limit: "Лимит запросов", error: "Ошибка сервиса",
};
const table = "w-full text-left text-sm tabular-nums text-text-secondary [&_th]:font-medium [&_th]:text-xs [&_th]:text-text-muted [&_tr]:border-b [&_tr]:border-border [&_tbody_tr:last-child]:border-0 [&_td]:px-3 [&_td]:py-3 [&_th]:px-3 [&_th]:py-2.5 [&_th]:whitespace-nowrap";
const number = (value?: number | null) => value == null ? "—" : value.toLocaleString("ru-RU");
const time = (stamp: string) => new Date(stamp).toLocaleTimeString("ru-RU", { timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit" });
const dateLabel = (day: string) => new Date(day).toLocaleDateString("ru-RU", { dateStyle: "medium", timeZone: "Europe/Moscow" });

function Period({ days, today, disabled, select }: { days: number; today?: boolean; disabled?: boolean; select: (days: number) => void }) {
  return <label className="relative block w-36">
    <span className={caption}>Период</span>
    <select className={field} disabled={disabled} value={days} onChange={e => select(Number(e.target.value))}>
      {today && <option value={1}>Сегодня</option>}
      <option value={7}>7 дней</option>
      <option value={14}>14 дней</option>
      <option value={30}>30 дней</option>
    </select>
  </label>;
}

type Props = {
  overview: Overview;
  days: number;
  refreshing: boolean;
  checking: boolean;
  refresh: (days: number, quota?: boolean) => Promise<void>;
};

export function SearchStatistics({ overview, days, refreshing, checking, refresh }: Props) {
  const [historyDays, setHistoryDays] = useState(7);
  const today = overview.daily[0];
  return <>
    <section className={panel + " @container"}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-4">
        <h2 className={heading + " mr-auto"}>Поиск по каналам</h2>
        <div className="flex items-center gap-1">
          <Period today days={days} disabled={refreshing || checking} select={value => refresh(value)} />
          <button className={iconButton} aria-label="Обновить статистику" disabled={refreshing || checking} onClick={() => refresh(days)}>
            <RefreshCw size={16} className={refreshing ? "motion-safe:animate-spin" : ""} />
          </button>
        </div>
      </div>
      <p className={hint + " mt-2"}>Для резервов показано число успешных ответов из числа попыток. Период включает сегодня по Москве.</p>
      <div className="mt-4 grid gap-3 @lg:grid-cols-2 @3xl:hidden">
        {sections.map(channel => {
          const usage = overview.channels[channel];
          return <div key={channel} className="rounded-xl border border-border p-4 text-sm">
            <h3 className="font-semibold">{channels[channel]}</h3>
            <dl className="mt-3 space-y-1.5 text-text-secondary tabular-nums">
              {[
                ["Поисков", number(usage.searches)], ["Нашёл основной", number(usage.hits[0])],
                ...[1, 2].map(i => ["Резерв " + i, number(usage.hits[i]) + " / " + number(usage.attempts[i])]),
                ["Без результата", number(usage.misses)], ["В среднем", usage.searches ? number(usage.average_ms) + " мс" : "—"],
              ].map(([label, value]) => <div key={label} className="flex justify-between gap-2"><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
            {Object.entries(usage.reasons).map(([key, count]) => <p key={key} className="mt-2 text-xs text-text-muted">{reasons[key] ?? key} · {number(count)}</p>)}
          </div>;
        })}
      </div>
      <div className="mt-3 hidden overflow-x-auto @3xl:block">
        <table aria-label="Поиск по каналам" className={table + " whitespace-nowrap [&_td:not(:first-child)]:text-right [&_th:not(:first-child)]:text-right"}>
          <thead><tr>{["Канал", "Поисков", "Нашёл основной", "Резерв 1", "Резерв 2", "Без результата", "В среднем"].map(label =>
            <th key={label}>{label}</th>)}</tr></thead>
          <tbody>{sections.map(channel => {
            const usage = overview.channels[channel];
            const switches = Object.entries(usage.reasons).map(([key, count]) => (reasons[key] ?? key) + " · " + number(count));
            return <Fragment key={channel}>
              <tr>
                <td className="font-medium text-text-primary">{channels[channel]}</td>
                <td>{number(usage.searches)}</td>
                <td title={"Попыток · " + number(usage.attempts[0])}>{number(usage.hits[0])}</td>
                {[1, 2].map(i => <td key={i}>{number(usage.hits[i])} / {number(usage.attempts[i])}</td>)}
                <td>{number(usage.misses)}</td>
                <td>{usage.searches ? number(usage.average_ms) + " мс" : "—"}</td>
              </tr>
              {!!switches.length && <tr><td colSpan={7} className="bg-bg-secondary text-xs whitespace-normal">
                Причины переключений — {switches.join(", ")}
              </td></tr>}
            </Fragment>;
          })}</tbody>
        </table>
      </div>
    </section>
    <section className={panel + " @container"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className={heading}>Расход запросов</h2>
        <button disabled={refreshing || checking} onClick={() => refresh(days, true)}
          className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-accent-primary px-4 text-sm font-semibold text-accent-primary hover:bg-accent-light disabled:opacity-60">
          <RefreshCw size={15} className={refreshing ? "motion-safe:animate-spin" : ""} />Обновить данные
        </button>
      </div>
      <div className="mt-5 grid gap-3 @2xl:grid-cols-3">
        {order.map(id => <div key={id} className="space-y-1.5 rounded-xl border border-border p-4 text-sm text-text-secondary tabular-nums">
          <h3 className="font-semibold text-text-primary">{shortName(id)}</h3>
          <p>Запросов магазина сегодня · <b className="text-text-primary">{number(today?.requests[id] ?? 0)}</b></p>
          {id === "dadata" && today?.synced_at && <>
            <p>Осталось · <b className="text-accent-primary">{number(today.dadata_remaining)}</b></p>
            <p>Учтено в DaData · {number(today.dadata_used)}</p>
            <p className="text-xs text-text-muted">Данные на {time(today.synced_at)} МСК</p>
          </>}
          {!overview.providers[id].configured ? <p>Провайдер не подключён</p>
            : id === "photon" ? <p>Данные об остатке недоступны</p>
            : id === "yandex" || overview.quota_status === "unconfigured" ? <p>Статистика провайдера не подключена</p>
            : overview.quota_status === "error" ? <p className="text-amber-800">Не удалось обновить данные DaData</p>
            : overview.quota_status === "pending" ? <p>Обновите данные для проверки остатка</p> : null}
        </div>)}
      </div>
      <p className={hint + " mt-3"}>Магазин учитывает запросы сайта и админки, включая проверки. DaData учитывает подсказки всего аккаунта. Сутки считаются по Москве.</p>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <h3 className="font-semibold">История по дням</h3>
        <Period days={historyDays} select={setHistoryDays} />
      </div>
      <div className="mt-3 overflow-x-auto">
        <table aria-label="История по дням" className={table + " @max-lg:table-fixed @max-lg:text-xs @max-lg:[&_td]:px-1 @max-lg:[&_th]:px-1 @max-lg:[&_td]:break-words"}>
          <thead><tr><th>Дата</th>{order.map(id => <th key={id}>{shortName(id)}</th>)}</tr></thead>
          <tbody>{overview.daily.slice(1, historyDays + 1).map(row => <tr key={row.day}>
            <td>
              <time dateTime={row.day} className="hidden @lg:inline">{dateLabel(row.day)}</time>
              <time dateTime={row.day} className="@lg:hidden">{row.day.slice(5).split("-").reverse().join(".")}</time>
            </td>
            {order.map(id => <td key={id}>
              {number(row.requests[id])}
              {id === "dadata" && row.synced_at && <p className="text-xs text-text-muted">{number(row.dadata_used)} в DaData на {time(row.synced_at)}</p>}
            </td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </section>
  </>;
}

export function SettingsHistory() {
  const [entries, setEntries] = useState<Change[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = async (before?: number) => {
    setLoading(true);
    setFailed(false);
    const size = before ? 20 : 3;
    try {
      const rows = await getHistory(size + 1, before);
      setMore(rows.length > size);
      setEntries(prev => [...(before ? prev : []), ...rows.slice(0, size)]);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, []);

  return <section className={panel + " @container"} aria-busy={loading}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className={heading}>История изменений</h2>
      {(more || failed) && <button disabled={loading} onClick={() => load(entries.at(-1)?.id)}
        className="cursor-pointer text-sm font-semibold text-accent-primary hover:underline disabled:opacity-60">
        {failed ? "Повторить" : entries.length > 3 ? "Показать ещё" : "Смотреть историю"}
      </button>}
    </div>
    {failed && <p role="alert" className="mt-3 text-sm text-error">Не удалось загрузить историю изменений.</p>}
    {!loading && !failed && !entries.length && <p className={hint + " mt-3"}>Настройки поиска пока не меняли.</p>}
    {!!entries.length && <div className="mt-3 overflow-x-auto">
      <table aria-label="История изменений" className={table + " @max-xl:[&_thead]:sr-only @max-xl:[&_tr]:grid @max-xl:[&_tr]:py-2 @max-xl:[&_td]:p-1 @max-xl:[&_td:nth-child(2)]:font-semibold"}>
        <thead><tr><th>Дата и время, МСК</th><th>Пользователь</th><th>Изменение</th></tr></thead>
        <tbody>{entries.map(entry => {
          const lines = changes(entry);
          return <tr key={entry.id}>
            <td className="whitespace-nowrap">{dateTime(entry.created_at)}</td>
            <td className="max-w-52 break-all">{entry.login}</td>
            <td className="space-y-1">{lines.length ? lines.map(line => <p key={line}>{line}</p>) : "Настройки сохранены без изменений"}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>}
  </section>;
}
