"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { BellRing, Check, Volume2 } from "lucide-react";
import { STORE_INFO } from "@/shared/config";
import { isAppStandalone } from "@/shared/lib/pwa-install";
import {
  completePwaSetup,
  configurePwaPermissions,
  isPwaSetupComplete,
  type PwaSetupResult,
} from "@/shared/lib/pwa-setup";
import { useModalFocus } from "@/shared/lib/useModalFocus";
import { Button } from "@/shared/ui/button/Button";

export const PwaFirstLaunchSetup = () => {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<PwaSetupResult | null>(null);
  const request = useRef<AbortController | null>(null);
  const close = () => {
    request.current?.abort();
    completePwaSetup();
    setOpen(false);
  };
  const ref = useModalFocus<HTMLDivElement>(open, close);
  useEffect(() => {
    const sync = () =>
      setOpen(!pathname.startsWith("/admin") && isAppStandalone() && !isPwaSetupComplete());
    sync();
    const display = window.matchMedia("(display-mode: standalone)");
    display.addEventListener("change", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      request.current?.abort();
      display.removeEventListener("change", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [pathname]);

  const configure = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    try {
      const outcome = await configurePwaPermissions(controller.signal);
      if (!controller.signal.aborted) setResult(outcome);
    } finally {
      request.current = null;
      setPending(false);
    }
  };
  if (!open) return null;

  const notificationText =
    result?.notifications === "granted"
      ? "Разрешение получено. Уведомления о заказах подключаются после входа в аккаунт."
      : result?.notifications === "denied"
        ? "Уведомления заблокированы. Разрешите их в настройках приложения на телефоне."
        : result?.notifications === "unsupported"
          ? "Этот браузер не поддерживает push. На iPhone откройте приложение с экрана «Домой» и проверьте обновления iOS."
          : result?.notifications === "default"
            ? "Разрешение пока не выдано. Его можно включить позже в профиле."
            : result?.notifications === "error"
              ? "Не удалось запросить разрешение. Повторите попытку или откройте настройки в профиле."
              : "Сообщим о сборке, готовности и доставке ваших заказов.";

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pwa-setup-title"
        aria-describedby="pwa-setup-description"
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-[2rem] bg-white p-5 shadow-2xl sm:p-8"
      >
        <Image
          src="/icon-192x192.png?v=20261129"
          alt=""
          width={64}
          height={64}
          className="mb-5 rounded-2xl bg-[#800024]"
        />
        <h2 id="pwa-setup-title" className="text-2xl font-extrabold tracking-tight text-slate-900">
          Добро пожаловать в «{STORE_INFO.name}»
        </h2>
        <p id="pwa-setup-description" className="mt-2 text-sm leading-6 text-slate-600">
          Настройте уведомления и звук. Вы всегда сможете изменить выбор в профиле.
        </p>
        <div className="my-6 space-y-5" aria-live="polite" aria-busy={pending}>
          <div className="flex gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              {result?.notifications === "granted" ? <Check size={20} /> : <BellRing size={20} />}
            </span>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Уведомления о заказах</h3>
              <p className="mt-1 text-sm leading-5 text-slate-600">{notificationText}</p>
            </div>
          </div>
          <div className="flex gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Volume2 size={20} />
            </span>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Звук в приложении</h3>
              <p className="mt-1 text-sm leading-5 text-slate-600">
                {result
                  ? result.sound
                    ? "Звук включён. Сигнал работает, пока приложение открыто."
                    : "Звук не включился. Проверьте громкость и повторите настройку в профиле."
                  : "При включении прозвучит короткий проверочный сигнал."}
              </p>
            </div>
          </div>
        </div>
        <p className="mb-5 text-xs leading-5 text-slate-500">
          Звук фоновых уведомлений регулируется настройками телефона. Проверьте громкость и
          беззвучный режим.
        </p>
        {!result ? (
          <Button
            disabled={pending}
            onClick={() => void configure()}
            className="h-auto min-h-12 w-full py-3 whitespace-normal"
          >
            {pending ? "Настраиваем…" : "Включить уведомления и звук"}
          </Button>
        ) : (
          <Button onClick={close} className="min-h-12 w-full">
            Продолжить
          </Button>
        )}
        {!result && (
          <Button variant="ghost" onClick={close} className="mt-2 h-auto min-h-11 w-full whitespace-normal">
            {pending ? "Продолжить без уведомлений" : "Настроить позже"}
          </Button>
        )}
      </div>
    </div>
  );
};
