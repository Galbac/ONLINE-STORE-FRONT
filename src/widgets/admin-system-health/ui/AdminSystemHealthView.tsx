import type { ReactNode } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  HardDrive,
  LockKeyhole,
  PauseCircle,
  Server,
  XCircle,
} from "lucide-react";
import type { AdminSystemHealthResponse } from "@/entities/admin-system-health";

interface AdminSystemHealthViewProps {
  health: AdminSystemHealthResponse;
}

type HealthCheck = AdminSystemHealthResponse[keyof AdminSystemHealthResponse];

export const AdminSystemHealthView = ({ health }: AdminSystemHealthViewProps) => {
  const checks: HealthCheck[] = [
    health.api,
    health.root,
    health.database,
    health.redis,
    health.storage,
    health.one_c,
  ];
  const warnings = getWarnings(checks);
  const averageResponseTime = getAverageResponseTime(checks);

  return (
    <div className="space-y-6">
      <section className="shift-list-head">
        <h1 className="text-text-primary text-2xl font-bold sm:text-3xl">Состояние системы / Мониторинг</h1>
        <p className="hidden lg:block text-text-secondary mt-2">
          Доступность API, базы данных, Redis, хранилища и интеграции с 1С.
        </p>
      </section>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4">
        {checks.map((check) => (
          <SummaryCard key={check.key} label={getCheckLabel(check)} result={check} value={getStatusTitle(check)} />
        ))}
      </section>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <article className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
          <div className="flex items-center gap-3">
            <span className="bg-bg-secondary text-accent-primary grid size-10 place-items-center rounded-lg">
              <Clock size={18} />
            </span>
            <div>
              <h2 className="text-text-primary text-lg font-bold">Время ответа</h2>
              <p className="text-text-secondary text-sm">
                Замерено серверной страницей при загрузке.
              </p>
            </div>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3">
            {checks.map((check) => (
              <SmallMetric
                key={check.key}
                label={getCheckLabel(check)}
                value={`${check.responseTimeMs} мс`}
              />
            ))}
          </div>
        </article>

        <article className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
          <p className="text-text-secondary text-sm">Среднее время</p>
          <p className="text-text-primary mt-2 text-3xl font-bold">{averageResponseTime} мс</p>
        </article>
      </section>

      <section className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
        <h2 className="text-text-primary text-lg font-bold">Предупреждения</h2>
        {warnings.length > 0 ? (
          <div className="mt-4 space-y-3">
            {warnings.map((warning) => (
              <div
                className="border-border bg-bg-secondary flex items-start gap-3 rounded-lg border p-4 text-sm"
                key={warning}
              >
                <AlertTriangle className="text-warning mt-0.5 shrink-0" size={18} />
                <p className="text-text-primary">{warning}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-success mt-4 text-sm font-bold">Критичных предупреждений нет.</p>
        )}
      </section>

      <section className="grid gap-5 xl:grid-cols-2">
        <DetailsCard icon={<Server size={18} />} result={health.api} title="API /api/health">
          <InfoRow label="Сервис" value={health.api.data?.service ?? "-"} />
          <InfoRow label="Версия" value={health.api.data?.version ?? "-"} />
          <InfoRow label="Окружение" value={health.api.data?.environment ?? "-"} />
        </DetailsCard>

        <DetailsCard icon={<Server size={18} />} result={health.root} title="Root /health">
          {Object.entries(health.root.data ?? {}).map(([key, value]) => (
            <InfoRow key={key} label={key} value={value} />
          ))}
        </DetailsCard>

        <DetailsCard icon={<Database size={18} />} result={health.database} title="База данных">
          <InfoRow label="База данных" value={health.database.data?.database ?? "-"} />
          <InfoRow
            label="Задержка"
            value={formatNullableLatency(health.database.data?.latency_ms)}
          />
          <InfoRow label="Сообщение" value={health.database.data?.message ?? "-"} />
        </DetailsCard>

        <DetailsCard icon={<Database size={18} />} result={health.redis} title="Redis">
          <InfoRow label="Сервис" value={health.redis.data?.service ?? "-"} />
          <InfoRow label="Задержка" value={formatNullableLatency(health.redis.data?.latency_ms)} />
        </DetailsCard>

        <DetailsCard icon={<HardDrive size={18} />} result={health.storage} title="Хранилище">
          <InfoRow label="Тип хранилища" value={health.storage.data?.storage_type ?? "-"} />
          <InfoRow
            label="Доступность"
            value={formatNullableBoolean(health.storage.data?.available)}
          />
          <InfoRow label="Чтение" value={formatNullableBoolean(health.storage.data?.readable)} />
          <InfoRow label="Запись" value={formatNullableBoolean(health.storage.data?.writable)} />
          <InfoRow label="Задержка" value={formatNullableLatency(health.storage.data?.latency_ms)} />
          <InfoRow label="Сообщение" value={health.storage.data?.message ?? "-"} />
        </DetailsCard>

        <DetailsCard icon={<Database size={18} />} result={health.one_c} title="1С">
          <InfoRow label="Включено" value={formatNullableBoolean(health.one_c.data?.enabled)} />
          <InfoRow label="Доступность" value={formatNullableBoolean(health.one_c.data?.available)} />
          <InfoRow label="Задержка" value={formatNullableLatency(health.one_c.data?.latency_ms)} />
          <InfoRow label="Сообщение" value={health.one_c.data?.message ?? "-"} />
        </DetailsCard>
      </section>
    </div>
  );
};

const SummaryCard = ({
  label,
  result,
  value,
}: {
  label: string;
  result: HealthCheck;
  value: string;
}) => (
  <article className="border-border bg-bg-primary shadow-soft flex min-w-0 flex-col rounded-lg border p-3 sm:p-5">
    <div className="flex flex-1 items-start justify-between gap-1">
      <p className="text-text-secondary text-xs sm:text-sm">{label}</p>
      <StatusIcon status={result.status} />
    </div>
    <p className="text-text-primary mt-2 text-sm font-bold break-words sm:text-xl">{value}</p>
    <p className="text-text-muted mt-2 text-sm">{result.responseTimeMs} мс</p>
  </article>
);

const DetailsCard = ({
  children,
  icon,
  result,
  title,
}: {
  children: ReactNode;
  icon: ReactNode;
  result: HealthCheck;
  title: string;
}) => (
  <article className="border-border bg-bg-primary shadow-soft rounded-lg border p-5">
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className="bg-bg-secondary text-accent-primary grid size-10 place-items-center rounded-lg">
          {icon}
        </span>
        <h2 className="text-text-primary text-lg font-bold">{title}</h2>
      </div>
      <StatusIcon status={result.status} />
    </div>
    <dl className="mt-5 grid gap-4 sm:grid-cols-[150px_minmax(0,1fr)]">
      <InfoRow label="Статус" value={getStatusTitle(result)} />
      <InfoRow label="Время ответа" value={`${result.responseTimeMs} мс`} />
      {result.error ? <InfoRow label="Ошибка" value={result.error} /> : null}
      {children}
    </dl>
  </article>
);

const StatusIcon = ({ status }: { status: HealthCheck["status"] }) => {
  if (status === "disabled") {
    return <PauseCircle className="text-text-muted shrink-0" size={19} />;
  }
  if (status === "restricted") {
    return <LockKeyhole className="text-text-muted shrink-0" size={19} />;
  }
  if (status === "ok") {
    return <CheckCircle2 className="text-success shrink-0" size={19} />;
  }

  if (status === "warning") {
    return <AlertTriangle className="text-warning shrink-0" size={19} />;
  }

  return <XCircle className="text-error shrink-0" size={19} />;
};

const SmallMetric = ({ label, value }: { label: string; value: string }) => (
  <div className="border-border bg-bg-secondary rounded-lg border p-2 sm:p-4">
    <p className="text-text-secondary text-xs sm:text-sm">{label}</p>
    <p className="text-text-primary mt-2 text-lg font-bold">{value}</p>
  </div>
);

const InfoRow = ({ label, value }: { label: string; value: string }) => (
  <>
    <dt className="text-text-secondary text-sm">{label}</dt>
    <dd className="text-text-primary min-w-0 text-sm font-bold break-words">{value}</dd>
  </>
);

const getWarnings = (checks: HealthCheck[]): string[] => {
  return checks.flatMap((check) => {
    const warnings: string[] = [];
    const label = getCheckLabel(check);

    if (check.status === "down" && !check.error) {
      warnings.push(`${label}: проверка недоступна или вернула критичный статус.`);
    }

    if (check.status === "warning") {
      warnings.push(`${label}: сервис работает с предупреждением.`);
    }

    if (check.responseTimeMs > 1000) {
      warnings.push(`${label}: время ответа выше 1000 мс.`);
    }

    if (check.error) {
      warnings.push(`${label}: ${check.error}`);
    }

    return warnings;
  });
};

const getAverageResponseTime = (checks: HealthCheck[]): number => {
  if (checks.length === 0) {
    return 0;
  }

  return Math.round(
    checks.reduce((total, check) => total + check.responseTimeMs, 0) / checks.length,
  );
};

const getCheckLabel = (check: HealthCheck): string => {
  const labels: Record<HealthCheck["key"], string> = {
    api: "API",
    database: "База данных",
    one_c: "1С",
    redis: "Redis",
    root: "Сервер",
    storage: "Хранилище",
  };

  return labels[check.key];
};

const getStatusTitle = (check: HealthCheck): string => {
  const titles: Record<HealthCheck["status"], string> = {
    disabled: "Отключено",
    down: "Недоступно",
    ok: "Работает",
    restricted: "Нет доступа",
    warning: "Внимание",
  };
  return titles[check.status];
};

const formatNullableLatency = (value?: number | null): string => {
  return typeof value === "number" ? `${value} мс` : "-";
};

const formatNullableBoolean = (value?: boolean | null): string => {
  if (value === true) {
    return "Да";
  }

  if (value === false) {
    return "Нет";
  }

  return "-";
};
