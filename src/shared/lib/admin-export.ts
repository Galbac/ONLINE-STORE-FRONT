/** Выгрузка охватывает все страницы текущей выборки в пределах лимита API. */
export function adminExportUrl(resource: "orders" | "products", filters: object) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (key !== "page" && key !== "limit" && typeof value === "string" && value.trim()) {
      query.set(key, value.trim());
    }
  }
  if (resource === "products") {
    if (!query.has("sort")) query.set("sort", "newest");
    if (!query.has("views_period")) query.set("views_period", "all");
  }
  return `/api/admin/${resource}/export` + (query.size ? `?${query}` : "");
}
