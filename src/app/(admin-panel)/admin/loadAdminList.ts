import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminApiClient } from "@/shared/api";
import { ROUTES } from "@/shared/config";
import { toPageSize } from "@/shared/lib/pagination";

export interface ListPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export function notificationTarget(value: string | string[] | undefined) {
  const id = typeof value === "string" ? Number(value) : NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

export async function loadAdminList<T extends { pages: number }>(
  url: string,
  searchParams: ListPageProps["searchParams"],
  filters?: (params: URLSearchParams) => Record<string, string | boolean | undefined>,
) {
  const token = (await cookies()).get("admin_access_token")?.value;
  if (!token) redirect(ROUTES.ADMIN_LOGIN);

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first) params.set(key, first);
  }
  const requested = Number(params.get("page"));
  const page = Number.isSafeInteger(requested) && requested > 0 ? requested : 1;
  const limit = toPageSize(params.get("limit"));
  const data = await adminApiClient.get<T>(url, { page, limit, ...filters?.(params) }, {
    Authorization: `Bearer ${token}`,
  }).catch(() => null);
  // Let the client retry transient errors and correct outdated page numbers.
  return data && page <= Math.max(1, data.pages) ? data : null;
}
