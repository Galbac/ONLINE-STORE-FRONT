import { channels, names, sections, type Change, type Provider, type Route } from "./api";

export const panel = "min-w-0 rounded-2xl border border-border bg-bg-primary p-4 shadow-[0_4px_16px_rgb(15_23_42/0.035)] sm:p-6";
export const heading = "text-lg font-semibold tracking-tight text-text-primary";
export const hint = "text-sm leading-relaxed text-text-secondary";
export const field = "h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-bg-primary px-3 text-sm text-text-primary hover:border-emerald-600 disabled:cursor-not-allowed disabled:opacity-60";
export const caption = "absolute -top-2 left-2.5 bg-bg-primary px-1 text-xs leading-4 text-text-secondary";
export const button = "inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg bg-accent-primary px-5 text-sm font-semibold text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-text-muted";
export const iconButton = "inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-text-secondary hover:bg-accent-light hover:text-accent-primary disabled:cursor-not-allowed disabled:opacity-50";
export const dateTime = (stamp: string) => new Date(stamp).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" });
export const shortName = (provider: Provider) => provider === "photon" ? "Photon" : names[provider];

export function chain(route: Route) {
  return [route.primary, ...(route.automatic ? [route.first, route.second] : [])]
    .filter((id): id is Provider => id !== null);
}

export function switchProvider(route: Route, slot: "primary" | "first" | "second", id: Provider | null): Route {
  if (slot === "primary") {
    if (!id) return route;
    return {
      ...route, primary: id,
      first: route.first === id ? route.primary : route.first,
      second: route.second === id ? route.primary : route.second,
    };
  }
  if (id === route.primary) return route;
  if (slot === "first") {
    return { ...route, first: id, second: !id ? null : id === route.second ? route.first : route.second };
  }
  if (!route.first || (!route.second && id === route.first)) return route;
  return { ...route, second: id, first: id === route.first ? route.second : route.first };
}

const roles = { primary: "Основной", first: "Резерв 1", second: "Резерв 2" };
const providerName = (id: Provider | null) => id ? shortName(id) : "Нет";

export function changes(entry: Change) {
  return sections.flatMap(channel => {
    const previous = entry.previous?.[channel];
    const current = entry.current[channel];
    const label = channels[channel];
    if (!previous) return [label + " · " + chain(current).map(shortName).join(" → ")];
    const lines: string[] = [];
    if (previous.automatic !== current.automatic) {
      lines.push(label + " · Автопереключение " + (current.automatic ? "включено" : "выключено"));
    }
    for (const slot of ["primary", "first", "second"] as const) {
      if (previous[slot] === current[slot]) continue;
      lines.push([label, roles[slot], providerName(previous[slot]) + " → " + providerName(current[slot])].join(" · "));
    }
    return lines;
  });
}
