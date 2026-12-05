"use client";

import { useEffect, useState } from "react";
import { Volume2 } from "lucide-react";
import {
  NOTIFICATION_SOUND_CHANGED,
  disableNotificationSound,
  enableNotificationSound,
  getNotificationSoundState,
} from "@/shared/lib/notification-sound";
import { Button } from "@/shared/ui/button/Button";

export const NotificationSoundControl = () => {
  const [state, setState] = useState({ enabled: false, ready: false });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const sync = () => setState(getNotificationSoundState());
    sync();
    window.addEventListener(NOTIFICATION_SOUND_CHANGED, sync);
    window.addEventListener("storage", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.removeEventListener(NOTIFICATION_SOUND_CHANGED, sync);
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", sync);
    };
  }, []);

  const toggle = async () => {
    setError(null);
    if (state.enabled && state.ready) {
      disableNotificationSound();
      return;
    }
    setPending(true);
    try {
      if (!(await enableNotificationSound())) {
        setError("Не удалось включить звук. Попробуйте ещё раз и проверьте настройки телефона.");
      }
      setState(getNotificationSoundState());
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-2">
      <Button
        variant="secondary"
        disabled={pending}
        onClick={() => void toggle()}
        className="h-auto min-h-11 w-full gap-2 py-2 whitespace-normal"
      >
        <Volume2 size={17} className="shrink-0" aria-hidden="true" />
        {pending
          ? "Включаем звук…"
          : state.enabled && state.ready
            ? "Выключить звук в приложении"
            : "Включить звук в приложении"}
      </Button>
      {state.enabled && !state.ready && (
        <button
          type="button"
          disabled={pending}
          onClick={disableNotificationSound}
          className="min-h-11 w-full rounded-xl px-3 text-sm text-slate-600 underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
        >
          Отключить звук на этом устройстве
        </button>
      )}
      <p className="text-xs leading-5 text-slate-600">
        {state.enabled && state.ready
          ? "Звук включён. "
          : "При включении прозвучит короткий сигнал. "}
        Сигнал работает, пока приложение открыто. Звук фоновых push включается в настройках
        уведомлений телефона; проверьте громкость и беззвучный режим.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
};
