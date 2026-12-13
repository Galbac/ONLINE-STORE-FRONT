"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Clock, XCircle } from "lucide-react";
import { orderApi, type OrderTrackingResponse, type OrderTrackingStep } from "@/entities/order";
import { getStoredAccessToken } from "@/shared/ui";

interface OrderTrackingTimelineProps {
  orderId: number;
  initialTracking?: OrderTrackingResponse | null;
  onUpdate?: (tracking: OrderTrackingResponse, signal: AbortSignal) => Promise<void>;
  paused?: boolean;
}

export const OrderTrackingTimeline = ({ orderId, initialTracking = null, onUpdate, paused }: OrderTrackingTimelineProps) => {
  const [tracking, setTracking] = useState<OrderTrackingResponse | null>(initialTracking);
  const [isLoading, setIsLoading] = useState(!initialTracking);
  const [error, setError] = useState(false);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const retryRequested = useRef(false);
  const trackingStatus = useRef<string | null>(initialTracking?.current_status ?? null);

  useEffect(() => {
    if (paused) return;
    const controller = new AbortController();
    const { signal } = controller;
    let inFlight = false;
    const load = async () => {
      if (inFlight || signal.aborted) return;
      inFlight = true;
      setIsLoading(true);
      try {
        const token = getStoredAccessToken();
        const data = await orderApi.getTracking(orderId, token);
        if (!signal.aborted && onUpdate) await onUpdate(data, signal);
        if (!signal.aborted) {
          trackingStatus.current = data.current_status;
          setTracking(data);
          setError(false);
        }
      } catch {
        if (!signal.aborted) setError(true);
      } finally {
        inFlight = false;
        if (!signal.aborted) {
          setIsLoading(false);
        }
      }
    };
    if (!initialTracking || retryAttempt > 0) void load();
    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      if (["delivered", "completed", "cancelled"].includes(trackingStatus.current ?? "")) {
        return;
      }
      void load();
    };
    const interval = setInterval(refresh, 12000);
    document.addEventListener("visibilitychange", refresh);

    return () => {
      controller.abort();
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [initialTracking, orderId, retryAttempt, onUpdate, paused]);

  useEffect(() => {
    if (!error && !isLoading && tracking && retryRequested.current) {
      headingRef.current?.focus();
      retryRequested.current = false;
    }
  }, [error, isLoading, tracking]);

  const errorMessage = error ? (
    <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">
      <p>Не удалось загрузить статус заказа. Попробуйте ещё раз.</p>
      <button
        className="mt-3 rounded-lg border border-rose-300 bg-white px-3 py-2 font-semibold disabled:cursor-wait disabled:opacity-60"
        disabled={isLoading}
        onClick={() => {
          retryRequested.current = true;
          setRetryAttempt(attempt => attempt + 1);
        }}
        type="button"
      >
        {isLoading ? "Загружаем…" : "Повторить загрузку статуса"}
      </button>
    </div>
  ) : null;

  if (!tracking) {
    if (errorMessage) return errorMessage;
    return (
      <div aria-label="Загрузка статуса заказа" role="status" className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm animate-pulse">
        <div className="h-6 w-48 rounded bg-slate-200" />
        <div className="mt-6 flex gap-4">
          <div className="h-12 w-12 rounded-xl bg-slate-200" />
          <div className="space-y-2 flex-1">
            <div className="h-4 w-1/3 rounded bg-slate-200" />
            <div className="h-3 w-2/3 rounded bg-slate-200" />
          </div>
        </div>
      </div>
    );
  }

  const isCancelled = tracking.current_status === "cancelled";

  return (
    <div aria-busy={isLoading} className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
      {errorMessage}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
        <div>
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-extrabold text-slate-900">
            Трекинг заказа {tracking.order_number}
          </h2>
          <p className="text-xs text-slate-500">
            Способ получения: {tracking.delivery_type === "pickup" ? "Самовывоз" : "Курьерская доставка"}
          </p>
        </div>
        {tracking.estimated_delivery ? (
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-emerald-700">
            <Clock size={14} />
            {tracking.estimated_delivery}
          </span>
        ) : null}
      </div>

      <div className="mt-6 relative space-y-7 before:absolute before:left-3.5 before:top-3 before:bottom-3 before:w-0.5 before:bg-slate-200">
        {tracking.steps.map((step: OrderTrackingStep) => {
          return (
            <div key={step.step_key} className="relative flex items-start gap-4">
              <span
                className={`relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full text-white ring-4 ring-white transition-all shadow-xs ${
                  isCancelled && step.step_key === "cancelled"
                    ? "bg-rose-500"
                    : step.is_completed
                    ? "bg-emerald-600 shadow-sm"
                    : "bg-slate-300"
                }`}
              >
                {isCancelled && step.step_key === "cancelled" ? (
                  <XCircle size={14} />
                ) : step.is_completed ? (
                  <Check size={14} strokeWidth={3} />
                ) : (
                  <span className="size-2 rounded-full bg-white" />
                )}
              </span>

              <div className="flex-1 min-w-0 pt-0.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3
                    className={`text-sm font-bold ${
                      step.is_current
                        ? "text-emerald-700 font-extrabold"
                        : step.is_completed
                        ? "text-slate-900"
                        : "text-slate-400"
                    }`}
                  >
                    {step.title}
                  </h3>
                  {step.timestamp ? (
                    <span className="text-[11px] font-medium text-slate-400">
                      {new Intl.DateTimeFormat("ru-RU", {
                        hour: "2-digit",
                        minute: "2-digit",
                      }).format(new Date(step.timestamp))}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-slate-500 leading-relaxed">{step.description}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
