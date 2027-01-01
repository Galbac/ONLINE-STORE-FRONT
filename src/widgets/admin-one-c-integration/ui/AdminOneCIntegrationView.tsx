"use client";

import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Play,
  RefreshCw,
  XCircle,
} from "lucide-react";
import {
  adminOneCApi,
  type AdminOneCOrderSyncResponse,
  type AdminOneCStatusResponse,
  type AdminOneCSyncKind,
  type AdminOneCSyncResponse,
  type AdminOneCSyncStatus,
  type HealthOneCResponse,
} from "@/entities/admin-integration";
import { getStoredAdminAccessToken, getAdminErrorMessage } from "@/shared/api";
import { ROUTES } from "@/shared/config";
import { useIsHydrated } from "@/shared/lib/hooks";

interface AdminOneCIntegrationViewProps {
  canSync: boolean;
  health: HealthOneCResponse | null;
  status: AdminOneCStatusResponse | null;
}

type SyncResult =
  | {
      kind: Exclude<AdminOneCSyncKind, "orders">;
      response: AdminOneCSyncResponse;
    }
  | {
      kind: "orders";
      response: AdminOneCOrderSyncResponse;
    };

const syncActions: Array<{
  kind: Exclude<AdminOneCSyncKind, "orders">;
  label: string;
}> = [
  { kind: "products", label: "Синхронизировать товары" },
  { kind: "prices", label: "Синхронизировать цены" },
  { kind: "stocks", label: "Синхронизировать остатки" },
];

export const AdminOneCIntegrationView = ({
  canSync,
  health: initialHealth,
  status: initialStatus,
}: AdminOneCIntegrationViewProps) => {
  const [status, setStatus] = useState(initialStatus);
  const [health, setHealth] = useState(initialHealth);
  const [fullSync, setFullSync] = useState(false);
  const [orderLimit, setOrderLimit] = useState("50");
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [pendingAction, setPendingAction] = useState<AdminOneCSyncKind | "refresh" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);
  const [isPending, startTransition] = useTransition();
  const isHydrated = useIsHydrated();
  const isBusy = !isHydrated || isPending || pendingAction !== null;
  const syncDisabled = isBusy || !canSync || !status?.enabled || !status.api_url_configured;

  const refreshState = async (): Promise<void> => {
    const accessToken = getStoredAdminAccessToken();
    const [nextStatus, nextHealth] = await Promise.allSettled([
      adminOneCApi.getStatus(accessToken),
      adminOneCApi.getHealth(accessToken),
    ]);
    setStatus(nextStatus.status === "fulfilled" ? nextStatus.value : null);
    setHealth(nextHealth.status === "fulfilled" ? nextHealth.value : null);
    if (nextStatus.status === "rejected") throw nextStatus.reason;
    if (nextHealth.status === "rejected") throw nextHealth.reason;
  };

  useLiveReload("integration", () => void refreshState().catch(err => setError(getAdminErrorMessage(err, "Не удалось обновить статус 1С."))));
  const showResult = async (result: SyncResult): Promise<void> => {
    setSyncResult(result);
    try {
      await refreshState();
    } catch (err: unknown) {
      setError(getAdminErrorMessage(err, "Результат получен, но обновить статус 1С не удалось."));
    }
  };

  const handleRefresh = (): void => {
    startTransition(async () => {
      try {
        setPendingAction("refresh");
        setError(null);
        setMessage(null);
        await refreshState();
        setMessage("Статус 1С обновлён.");
      } catch (err: unknown) {
        setMessage(null);
        setError(getAdminErrorMessage(err, "Не удалось обновить статус 1С."));
      } finally {
        setPendingAction(null);
      }
    });
  };

  const handleSync = (kind: Exclude<AdminOneCSyncKind, "orders">): void => {
    startTransition(async () => {
      try {
        setPendingAction(kind);
        setSyncResult(null);
        setError(null);
        setMessage(null);
        const response = await adminOneCApi.sync(
          kind,
          { full_sync: fullSync },
          getStoredAdminAccessToken(),
        );

        await showResult({ kind, response });
      } catch (err: unknown) {
        setSyncResult(null);
        setError(getAdminErrorMessage(err, "Не удалось запустить синхронизацию. Проверьте доступность 1С или права."));
      } finally {
        setPendingAction(null);
      }
    });
  };

  const handleOrdersSync = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const parsedLimit = Number(orderLimit);

    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 200) {
      setError("Лимит заказов должен быть от 1 до 200.");
      return;
    }

    startTransition(async () => {
      try {
        setPendingAction("orders");
        setSyncResult(null);
        setError(null);
        setMessage(null);
        const response = await adminOneCApi.syncOrders(
          {
            limit: parsedLimit,
            only_errors: onlyErrors,
          },
          getStoredAdminAccessToken(),
        );

        await showResult({ kind: "orders", response });
      } catch (err: unknown) {
        setSyncResult(null);
        setError(getAdminErrorMessage(err, "Не удалось синхронизировать заказы. Проверьте доступность 1С или права."));
      } finally {
        setPendingAction(null);
      }
    });
  };

  return (
    <div className="space-y-6">
      <section className="shift-list-head flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Интеграция с 1С</h1>
          <p className="hidden lg:block text-text-secondary mt-2">
            Статус обмена, доступность сервиса и ручной запуск синхронизаций.
          </p>
        </div>
        <button
          className="border-border hover:bg-bg-hover inline-flex h-11 items-center justify-center gap-2 rounded-lg border px-4 text-sm font-bold transition disabled:opacity-60"
          disabled={isBusy}
          onClick={handleRefresh}
          type="button"
        >
          <RefreshCw size={16} />
          Обновить
        </button>
      </section>

      {message ? <Alert tone="success">{message}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}

      <section className="shift-facts grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Статус интеграции"
          tone={getStatusTone(status?.status)}
          value={status ? getStatusLabel(status.status) : "Нет данных"}
        />
        <SummaryCard
          label="Доступность 1С"
          tone={status ? (status.available ? "success" : "error") : "warning"}
          value={status ? (status.available ? "Доступна" : "Недоступна") : "Нет данных"}
        />
        <SummaryCard
          label="Последний успешный обмен"
          value={formatDateTime(status?.last_success_sync_at)}
        />
        <SummaryCard label="Активные задачи" value={status ? String(status.active_jobs_count) : "Нет данных"} />
      </section>

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(360px,0.65fr)]">
        <article className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
          <SectionTitle icon={<Database size={18} />} title="Состояние подключения" />
          <dl className="mt-5 grid gap-4 sm:grid-cols-[210px_minmax(0,1fr)]">
            <InfoRow label="Интеграция" value={status ? (status.enabled ? "Включена" : "Отключена") : "Нет данных"} />
            <InfoRow
              label="Адрес API"
              value={status ? (status.api_url_configured ? "Настроен" : "Не настроен") : "Нет данных"}
            />
            <InfoRow label="Состояние сервиса" value={health?.status === "healthy" || health?.status === "ok" ? "В норме" : (health ? getStatusLabel(health.status) : "Нет данных")} />
            <InfoRow label="Сервис доступен" value={health ? (health.available ? "Да" : "Нет") : "Нет данных"} />
            <InfoRow label="Время ответа" value={formatLatency(health?.latency_ms)} />
            <InfoRow label="Сообщение сервиса" value={health ? health.message ?? "Нет сообщения" : "Нет данных"} />
          </dl>
        </article>

        <article className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
          <SectionTitle icon={<AlertTriangle size={18} />} title="Последние ошибки" />
          {status?.last_error_message ? (
            <div className="mt-5 space-y-3">
              <p className="text-error text-sm font-bold [overflow-wrap:anywhere]">{status.last_error_message}</p>
              <p className="text-text-secondary text-sm">{formatDateTime(status.last_error_at)}</p>
            </div>
          ) : (
            <p className="text-text-secondary mt-5 text-sm">{status?.enabled ? "Ошибок обмена нет." : "Нет данных об ошибках."}</p>
          )}
        </article>
      </section>

      <section className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
        <SectionTitle icon={<Clock size={18} />} title="Последние обмены" />
        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <SmallMetric label="Товары" value={formatDateTime(status?.last_products_sync_at)} />
          <SmallMetric label="Цены" value={formatDateTime(status?.last_prices_sync_at)} />
          <SmallMetric label="Остатки" value={formatDateTime(status?.last_stocks_sync_at)} />
          <SmallMetric label="Заказы" value={formatDateTime(status?.last_orders_sync_at)} />
        </div>
      </section>

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(360px,0.65fr)]">
        <article className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
          <SectionTitle icon={<Play size={18} />} title="Синхронизация каталога" />
          <label className="mt-5 flex items-center gap-3 text-sm font-bold">
            <input
              disabled={syncDisabled}
              checked={fullSync}
              className="accent-accent-primary size-4"
              onChange={(event) => setFullSync(event.target.checked)}
              type="checkbox"
            />
            Полная синхронизация
          </label>
          <div className="mt-5 grid gap-3 sm:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3">
            {syncActions.map((action) => (
              <SyncButton
                disabled={syncDisabled}
                isPending={pendingAction === action.kind}
                key={action.kind}
                label={action.label}
                onClick={() => handleSync(action.kind)}
              />
            ))}
          </div>
        </article>

        <article className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
          <SectionTitle icon={<Play size={18} />} title="Синхронизация заказов" />
          <form className="mt-5 space-y-4" onSubmit={handleOrdersSync}>
            <label className="block">
              <span className="mb-2 block text-sm font-bold">Лимит заказов</span>
              <input
                className="border-border focus:border-accent-primary bg-bg-primary h-11 w-full rounded-lg border px-3 text-sm transition outline-none"
                disabled={syncDisabled}
                max="200"
                min="1"
                onChange={(event) => setOrderLimit(event.target.value)}
                required
                type="number"
                value={orderLimit}
              />
            </label>
            <label className="flex items-center gap-3 text-sm font-bold">
              <input
                disabled={syncDisabled}
                checked={onlyErrors}
                className="accent-accent-primary size-4"
                onChange={(event) => setOnlyErrors(event.target.checked)}
                type="checkbox"
              />
              Только ошибки
            </label>
            <SyncButton
              disabled={syncDisabled || !Number.isInteger(Number(orderLimit)) || Number(orderLimit) < 1 || Number(orderLimit) > 200}
              isPending={pendingAction === "orders"}
              label="Синхронизировать заказы"
              type="submit"
            />
          </form>
        </article>
      </section>

      {syncResult ? <SyncResultPanel result={syncResult} /> : null}
    </div>
  );
};

const SyncButton = ({
  disabled,
  isPending,
  label,
  onClick,
  type = "button",
}: {
  disabled: boolean;
  isPending: boolean;
  label: string;
  onClick?: () => void;
  type?: "button" | "submit";
}) => (
  <button
    className="bg-accent-primary text-accent-contrast hover:bg-accent-hover inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-bold transition disabled:opacity-60"
    disabled={disabled}
    onClick={onClick}
    type={type}
  >
    <Play className="shrink-0" size={16} />
    <span className="min-w-0 [overflow-wrap:anywhere]">{isPending ? "Выполняется…" : label}</span>
  </button>
);

const syncLabels: Record<AdminOneCSyncStatus, string> = {
  error: "Ошибка обмена",
  partial: "Выполнено частично",
  started: "Выполняется",
  success: "Успешно",
};

const SyncResultPanel = ({ result }: { result: SyncResult }) => {
  const { response } = result;
  const orders = "processed" in response;
  const problems = orders ? [] : response.errors ?? [];
  const errorCount = orders ? response.errors : problems.length;
  const accepted = orders ? response.synced : (response.created ?? 0) + (response.updated ?? 0);
  const status = errorCount > 0 ? (accepted > 0 ? "partial" : "error") : response.status;
  const hasErrors = status === "error" || status === "partial";

  return (
    <section
      aria-label="Результат обмена"
      className="border-border bg-bg-primary shadow-soft min-w-0 rounded-lg border p-5"
      role={hasErrors ? "alert" : "status"}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex flex-wrap items-center gap-2 text-lg font-bold">
          <StatusIcon tone={hasErrors ? "error" : status === "started" ? "warning" : "success"} />
          {getSyncKindLabel(result.kind)} · <span>{syncLabels[status]}</span>
        </h2>
        <Link prefetch={false} href={ROUTES.ADMIN_INTEGRATION_1C_LOGS} className="text-accent-primary text-sm font-bold underline">
          Журнал обмена
        </Link>
      </div>
      <dl className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 sm:grid-cols-[180px_minmax(0,1fr)]">
        <InfoRow label="Номер задачи" value={String(response.job_id)} />
        {orders ? (
          <>
            <InfoRow label="Обработано" value={String(response.processed)} />
            <InfoRow label="Синхронизировано" value={String(response.synced)} />
          </>
        ) : (
          <>
            {response.created != null ? <InfoRow label="Создано" value={String(response.created)} /> : null}
            {response.updated != null ? <InfoRow label="Обновлено" value={String(response.updated)} /> : null}
          </>
        )}
        <InfoRow label="Ошибки" value={String(errorCount)} />
      </dl>
      {!orders && response.message ? <p className="mt-3 text-sm break-words">{response.message}</p> : null}
      {problems.length ? (
        <ul className="text-error mt-3 max-h-56 list-disc space-y-1 overflow-y-auto pl-5 text-sm [overflow-wrap:anywhere]">
          {problems.map((problem, index) => (
            <li key={index}>
              {[problem.product_external_1c_id ?? problem.external_1c_id, problem.message].filter(Boolean).join(" — ")}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
};

const SectionTitle = ({ icon, title }: { icon: ReactNode; title: string }) => (
  <div className="flex items-center gap-3">
    <span className="bg-bg-secondary text-accent-primary grid size-10 place-items-center rounded-lg">
      {icon}
    </span>
    <h2 className="text-text-primary text-lg font-bold">{title}</h2>
  </div>
);

const SummaryCard = ({
  label,
  tone,
  value,
}: {
  label: string;
  tone?: "error" | "success" | "warning";
  value: string;
}) => (
  <article className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
    <div className="flex items-center justify-between gap-3">
      <p className="text-text-secondary text-sm">{label}</p>
      {tone ? <StatusIcon tone={tone} /> : null}
    </div>
    <p className="text-text-primary mt-2 text-xl font-bold break-words">{value}</p>
  </article>
);

const StatusIcon = ({ tone }: { tone: "error" | "success" | "warning" }) => {
  if (tone === "success") {
    return <CheckCircle2 className="text-success shrink-0" size={18} />;
  }

  if (tone === "warning") {
    return <AlertTriangle className="text-warning shrink-0" size={18} />;
  }

  return <XCircle className="text-error shrink-0" size={18} />;
};

const SmallMetric = ({ label, value }: { label: string; value: string }) => (
  <div className="border-border bg-bg-secondary rounded-lg border p-4">
    <p className="text-text-secondary text-sm">{label}</p>
    <p className="text-text-primary mt-2 text-sm font-bold break-words">{value}</p>
  </div>
);

const InfoRow = ({ label, value }: { label: string; value: string }) => (
  <>
    <dt className="text-text-secondary text-sm">{label}</dt>
    <dd className="text-text-primary min-w-0 text-sm font-bold break-words">{value}</dd>
  </>
);

const Alert = ({ children, tone }: { children: ReactNode; tone: "error" | "success" }) => (
  <div
    role={tone === "error" ? "alert" : "status"}
    className={
      tone === "success"
        ? "border-border bg-bg-primary text-success rounded-lg border p-4 text-sm font-bold"
        : "border-border bg-bg-primary text-error rounded-lg border p-4 text-sm font-bold"
    }
  >
    {children}
  </div>
);

const getStatusTone = (status?: string): "error" | "success" | "warning" => {
  if (status === "ok") {
    return "success";
  }

  if (status === "disabled") {
    return "warning";
  }

  return "error";
};

const getStatusLabel = (status: string): string => {
  const labels: Record<string, string> = {
    disabled: "Отключена",
    error: "Ошибка",
    ok: "Работает",
  };

  return labels[status] ?? status;
};

const getSyncKindLabel = (kind: AdminOneCSyncKind): string => {
  const labels: Record<AdminOneCSyncKind, string> = {
    orders: "Заказы",
    prices: "Цены",
    products: "Товары",
    stocks: "Остатки",
  };

  return labels[kind];
};

const formatDateTime = (value?: string | null): string => {
  if (!value) {
    return "Нет данных";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};

const formatLatency = (value?: number | null): string => {
  return typeof value === "number" ? `${value} мс` : "Нет данных";
};
