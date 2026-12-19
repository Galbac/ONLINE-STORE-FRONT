"use client";

import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import {
  ADMIN_ORDER_AUDIO_CHANGED_EVENT,
  enableAdminOrderSound,
  getAdminOrderAudioState,
  playAdminOrderSound,
  setAdminOrderDeviceVolume,
} from "@/shared/lib/admin-order-sound";

export const AdminOrderSoundControl = () => {
  const [state, setState] = useState({ ready: false, volume: 1 });
  const panel = useRef<HTMLDetailsElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (panel.current && !panel.current.contains(e.target as Node)) panel.current.open = false;
    };
    document.addEventListener("pointerdown", outside);
    return () => { document.removeEventListener("pointerdown", outside); clearTimeout(timer.current); };
  }, []);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const sync = () => setState(getAdminOrderAudioState());
    sync();
    window.addEventListener(ADMIN_ORDER_AUDIO_CHANGED_EVENT, sync);
    window.addEventListener("storage", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.removeEventListener(ADMIN_ORDER_AUDIO_CHANGED_EVENT, sync);
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", sync);
    };
  }, []);

  const preview = async () => {

    setError(null);
    try {
      if (!(await enableAdminOrderSound()) || !(await playAdminOrderSound(1))) {
        setError(
          "Звук недоступен. Проверьте громкость и разрешения браузера и попробуйте ещё раз.",
        );
      }
      setState(getAdminOrderAudioState());
    } catch {
      setError("Не удалось воспроизвести сигнал");
    }
  };

  return (
    <details ref={panel} className="relative">
      <summary
        aria-label="Звук новых заказов"
        title={
          state.ready && state.volume > 0
            ? "Звук новых заказов"
            : "Нажмите, чтобы включить звук заказов"
        }
        className="flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center rounded-xl border border-slate-200 bg-white text-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none [&::-webkit-details-marker]:hidden"
      >
        {state.ready && state.volume > 0 ? <Volume2 size={19} /> : <VolumeX size={19} />}
      </summary>
      <div className="absolute top-full right-0 z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl">
        <p className="text-sm font-bold">Звук новых заказов</p>
        <label className="block text-xs text-slate-600">
          Громкость устройства: {Math.round(state.volume * 100)}%
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={state.volume}
            onChange={(event) => {
              const volume = Number(event.target.value);
              setAdminOrderDeviceVolume(volume);
              clearTimeout(timer.current);
              if (volume > 0) {
                void enableAdminOrderSound();
                timer.current = setTimeout(() => void preview(), 140);
              }
            }}
            className="mt-1 h-11 w-full accent-emerald-600"
          />
        </label>

        <p className="text-xs leading-5 text-slate-600">
          Общие настройки — в разделе «Уведомления». На телефоне звук работает, пока админка
          открыта.
        </p>
        {error && (
          <p role="alert" className="text-xs text-red-700">
            {error}
          </p>
        )}
      </div>
    </details>
  );
};
