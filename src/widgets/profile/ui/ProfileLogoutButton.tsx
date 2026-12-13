"use client";

import { useTransition } from "react";
import { LogOut } from "lucide-react";
import { authApi } from "@/entities/auth";
import { cn, ROUTES } from "@/shared/config";
import { clearStoredAuth, getStoredRefreshToken } from "@/shared/ui";

export const ProfileLogoutButton = () => {
  const [isPending, startTransition] = useTransition();

  const handleLogout = (): void => {
    startTransition(async () => {
      const refreshToken = getStoredRefreshToken();

      try {
        if (refreshToken) {
          await authApi.logout({ refresh_token: refreshToken });
        }
      } catch {
        // Локальный выход важнее сетевой ошибки: токены всё равно удаляем ниже.
      } finally {
        clearStoredAuth();
        window.location.href = ROUTES.LOGIN;
      }
    });
  };

  return (
    <button
      className={cn(
        "inline-flex h-11 shrink-0 items-center justify-center gap-1.5 sm:h-12 sm:min-w-36 sm:gap-2.5 rounded-xl border border-rose-200/90 bg-rose-50 px-3 text-sm sm:px-5 font-bold text-rose-700 shadow-xs transition-all hover:border-rose-300 hover:bg-rose-100 hover:text-rose-800 active:scale-[0.98] disabled:cursor-wait disabled:opacity-70",
        isPending && "cursor-wait opacity-70",
      )}
      type="button"
      disabled={isPending}
      onClick={handleLogout}
    >
      <LogOut size={20} />
      Выйти
    </button>
  );
};
