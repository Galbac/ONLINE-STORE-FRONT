export const STATUS_OPTIONS = [
  ["", "Все"],
  ["new", "Новые"],
  ["in_progress", "В работе"],
  ["resolved", "Решённые"],
] as const;
export const initialFilters = { search: "", status: "", subject: "", from: "", to: "", withPhotos: false };

export function readFilters(searchParams: URLSearchParams): typeof initialFilters {
  const date = (key: string) => {
    const value = searchParams.get(key) ?? "";
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) ? value : "";
  };
  return {
    search: searchParams.get("q")?.slice(0, 300) ?? "",
    status: STATUS_OPTIONS.find(([key]) => key === searchParams.get("status"))?.[0] ?? "",
    subject: searchParams.get("subject") ?? "",
    from: date("from"),
    to: date("to"),
    withPhotos: searchParams.get("with_photos") === "true",
  };
}

export function feedbackParams(filters: typeof initialFilters) {
  const midnight = (date: string) => new Date(date + "T00:00:00+03:00").getTime();
  return {
    status: filters.status || undefined,
    subject: filters.subject || undefined,
    q: filters.search.trim() || undefined,
    with_photos: filters.withPhotos || undefined,
    date_from: filters.from ? new Date(midnight(filters.from)).toISOString() : undefined,
    date_to: filters.to ? new Date(midnight(filters.to) + 86400000).toISOString() : undefined,
  };
}
