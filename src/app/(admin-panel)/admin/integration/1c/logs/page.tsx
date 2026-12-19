import { toPageSize } from "@/shared/lib/pagination";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { adminOneCApi, type AdminOneCLogsParams } from "@/entities/admin-integration";
import { getAdminErrorMessage } from "@/shared/api";
import { ROUTES } from "@/shared/config";
import { AdminOneCLogsView, createLogsHref, type AdminOneCLogFilters } from "@/widgets/admin-one-c-logs";

interface AdminOneCLogsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: AdminOneCLogsPageProps) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("admin_access_token")?.value;

  if (!accessToken) {
    redirect(ROUTES.ADMIN_LOGIN);
  }

  const filters = getFilters(await searchParams);

  let logs;
  try {
    logs = await adminOneCApi.getLogs(getLogsParams(filters), accessToken);
  } catch (error: unknown) {
    return (
      <section className="border-border bg-bg-primary shadow-soft rounded-lg border p-5 sm:p-6">
        <h1 className="text-text-primary text-2xl font-bold">Логи 1С</h1>
        <p role="alert" className="text-text-secondary mt-3 leading-7">
          {getAdminErrorMessage(error, "Не удалось загрузить логи обмена. Обновите страницу или войдите заново.")}
        </p>
        <Link prefetch={false} href={ROUTES.ADMIN_INTEGRATION_1C_LOGS} className="text-accent-primary mt-4 inline-block font-bold underline">
          Сбросить фильтры
        </Link>
      </section>
    );
  }

  const lastPage = Math.max(logs.pages, 1);
  if (logs.page > lastPage) {
    redirect(createLogsHref(filters, lastPage));
  }
  return <AdminOneCLogsView filters={filters} logs={logs} />;
}

const getFilters = (
  searchParams: Record<string, string | string[] | undefined>,
): AdminOneCLogFilters => {
  return {
    date_from: getSearchParam(searchParams.date_from),
    date_to: getSearchParam(searchParams.date_to),
    direction: getSearchParam(searchParams.direction),
    entity_type: getSearchParam(searchParams.entity_type),
    limit: String(toPageSize(searchParams.limit)),
    page: getPageParam(searchParams.page),
    q: getSearchParam(searchParams.q),
    status: getSearchParam(searchParams.status),
  };
};

const getLogsParams = (filters: AdminOneCLogFilters): AdminOneCLogsParams => {
  const params: AdminOneCLogsParams = {
    limit: filters.limit,
    page: filters.page,
  };

  if (filters.date_from) {
    params.date_from = `${filters.date_from}T00:00:00`;
  }

  if (filters.date_to) {
    params.date_to = `${filters.date_to}T23:59:59.999999`;
  }

  if (filters.direction) {
    params.direction = filters.direction;
  }

  if (filters.entity_type) {
    params.entity_type = filters.entity_type;
  }

  if (filters.q) {
    params.q = filters.q;
  }

  if (filters.status) {
    params.status = filters.status;
  }

  return params;
};

const getSearchParam = (value: string | string[] | undefined): string => {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }

  return value ?? "";
};

const getPageParam = (value: string | string[] | undefined): string => {
  const page = Number(getSearchParam(value));

  if (!Number.isInteger(page) || page < 1) {
    return "1";
  }

  return String(page);
};
