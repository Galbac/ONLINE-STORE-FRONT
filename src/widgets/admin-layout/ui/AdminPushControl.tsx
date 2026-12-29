"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, BellRing } from "lucide-react";
import {
  isPushSubscribedForAccount,
  isPushSupported,
  subscribeToPush,
  unsubscribeFromPush,
} from "@/shared/lib/push-notifications";

export function AdminPushControl() {
  const panel = useRef<HTMLDetailsElement>(null);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [supported, setSupported] = useState(false);
  const revision = useRef(0);

  useEffect(() => {
    let active = true;
    setSupported(isPushSupported());
    const outside = (event: PointerEvent) => {
      if (panel.current && !panel.current.contains(event.target as Node)) panel.current.open = false;
    };
    const refresh = async () => {
      const request = ++revision.current;
      const subscribed = await isPushSubscribedForAccount("staff").catch(() => false);
      if (active && request === revision.current) setEnabled(subscribed);
    };
    void refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("pointerdown", outside);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("pointerdown", outside);
    };
  }, []);

  async function toggle() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = enabled ? { success: await unsubscribeFromPush("staff") } : await subscribeToPush("staff");
      revision.current++;
      if (result.success) setEnabled(!enabled);
      else setError(result.error || "Не удалось изменить подписку. Попробуйте ещё раз.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details ref={panel} data-push-panel className="lg:relative" onKeyDown={event => {
      if (event.key === "Escape" && panel.current?.open) {
        event.stopPropagation();
        panel.current.open = false;
        panel.current.querySelector("summary")?.focus();
      }
    }}>
      <summary aria-label="Уведомления сотрудника" title="Уведомления сотрудника"
        className="flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center rounded-xl border border-slate-200 bg-white text-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 [&::-webkit-details-marker]:hidden">
        {enabled ? <BellRing size={19} /> : <Bell size={19} />}
      </summary>
      <div className="absolute bottom-full left-1/2 z-50 mb-2 max-h-[calc(90dvh-6rem-var(--sab))] w-64 max-w-[calc(100vw-3rem)] -translate-x-1/2 overflow-y-auto overscroll-contain space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-900 shadow-xl lg:top-full lg:right-0 lg:bottom-auto lg:left-auto lg:mt-2 lg:translate-x-0 lg:mb-0">
        <p className="font-bold">Уведомления сотрудника</p>
        <p role="status" className="text-slate-600">
          {!supported ? "В этом браузере уведомления недоступны. На iPhone добавьте сайт на экран «Домой»."
            : enabled ? "В этом браузере включены уведомления по вашей работе."
            : "Получайте уведомления о заказах и обращениях в рамках своей роли."}
        </p>
        {supported && (
          <button type="button" className="min-h-11 w-full rounded-xl bg-emerald-700 px-3 py-2 font-bold text-white disabled:opacity-60"
            onClick={toggle} disabled={busy}>
            {busy ? "Подождите…" : enabled ? "Отключить в браузере" : "Включить в браузере"}
          </button>
        )}
        {error && <p role="alert" className="text-rose-700 [overflow-wrap:anywhere]">{error}</p>}
      </div>
    </details>
  );
}
