"use client";

import { createPortal } from "react-dom";
import { useModalFocus } from "@/shared/lib/useModalFocus";

import { useState, useTransition } from "react";
import { AlertTriangle, Eye, EyeOff, Loader2, Trash2, X } from "lucide-react";
import { userApi } from "@/entities/user";
import { authApi } from "@/entities/auth";
import { clearStoredAuth, getStoredRefreshToken } from "@/shared/ui";
import { extractErrorMessage } from "@/shared/api";
import { ROUTES } from "@/shared/config";

interface DeleteAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DeleteAccountModal = ({ isOpen, onClose }: DeleteAccountModalProps) => {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDeleting, startDeleting] = useTransition();
  const dialogRef = useModalFocus<HTMLDivElement>(isOpen, onClose, !isDeleting);

  if (!isOpen) return null;

  const handleDelete = (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError("Введите пароль для подтверждения удаления");
      return;
    }
    if (!confirm) {
      setError("Подтвердите удаление аккаунта");
      return;
    }

    setError(null);
    startDeleting(async () => {
      try {
        await userApi.deleteMe({ password, confirm: true });
        try {
          await authApi.logout({ refresh_token: getStoredRefreshToken() ?? "__cookie__" });
        } catch {
          // Аккаунт уже удалён; BFF очищает cookies и при отказе API в выходе.
        }
        clearStoredAuth();
        onClose();
        window.location.href = ROUTES.HOME;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, "Не удалось удалить аккаунт. Проверьте пароль или завершите активные заказы."));
      }
    });
  };

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-in fade-in-0 duration-150">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="delete-account-title" className="relative max-h-[calc(100dvh-32px)] overflow-y-auto w-full max-w-md rounded-3xl border border-rose-200 bg-white p-6 sm:p-7 shadow-2xl animate-in zoom-in-95 duration-150">
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть удаление аккаунта"
          disabled={isDeleting}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1.5 rounded-full hover:bg-slate-100 transition"
        >
          <X size={18} />
        </button>

        <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-700">
          <AlertTriangle size={26} />
        </div>

        <h3 id="delete-account-title" className="text-lg font-bold text-slate-900">Удаление аккаунта</h3>
        <p className="mt-1 text-xs text-slate-500 leading-relaxed">
          Вы уверены, что хотите удалить свой аккаунт? Профиль будет деактивирован, и доступ к аккаунту будет закрыт.
        </p>

        {error ? (
          <div role="alert" className="mt-4 rounded-xl bg-rose-50 border border-rose-200/80 p-3 text-xs font-semibold text-rose-800">
            {error}
          </div>
        ) : null}

        <form onSubmit={handleDelete} className="mt-5 space-y-4">
          <div>
            <label htmlFor="delete-account-password" className="block text-xs font-bold text-slate-700 mb-1.5">
              Пароль от аккаунта для подтверждения:
            </label>
            <div data-field-group className="flex items-center rounded-xl border border-slate-300 bg-white pl-3.5 focus-within:border-slate-400">
              <input
                id="delete-account-password"
                autoComplete="current-password"
                type={showPassword ? "text" : "password"}
                required
                placeholder="Введите текущий пароль"
                value={password}
                aria-invalid={Boolean(error?.toLowerCase().includes("парол"))}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError(null);
                }}
                className="h-11 min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none"
              />
              <button
                type="button"
                aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"}
                aria-controls="delete-account-password"
                onClick={() => setShowPassword((shown) => !shown)}
                className="grid size-11 shrink-0 cursor-pointer place-items-center text-slate-500 hover:text-slate-700"
              >
                {showPassword ? <Eye size={17} /> : <EyeOff size={17} />}
              </button>
            </div>
          </div>

          <label className="flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={confirm}
              onChange={(e) => setConfirm(e.target.checked)}
              className="mt-0.5 size-4 rounded text-rose-600 accent-rose-600 cursor-pointer"
            />
            <span className="text-xs text-slate-600 leading-normal font-medium">
              Подтверждаю деактивацию и удаление своего аккаунта
            </span>
          </label>

          <div className="flex justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="h-11 rounded-xl px-4 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={isDeleting || !password.trim() || !confirm}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 text-xs font-bold text-white shadow-sm shadow-rose-700/20 hover:bg-rose-700 active:scale-95 disabled:opacity-50 transition cursor-pointer"
            >
              {isDeleting ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Удаление...</span>
                </>
              ) : (
                <>
                  <Trash2 size={15} />
                  <span>Удалить аккаунт</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  , document.body);
};
