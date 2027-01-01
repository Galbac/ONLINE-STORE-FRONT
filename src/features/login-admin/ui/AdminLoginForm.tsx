"use client";

import { useEffect, useState, useTransition } from "react";
import { AlertCircle, Eye, EyeOff, Loader2, UserRound } from "lucide-react";
import { adminAuthApi } from "@/entities/admin-auth";
import { AdminApiError, clearStoredAdminAuth, storeAdminAuthTokens } from "@/shared/api";
import { cn, ROUTES } from "@/shared/config";
import { getSafeInternalPath } from "@/shared/lib/safe-redirect";
import { isStaffPhone, normalizePhoneNumber } from "@/shared/lib/format/phone";

interface AdminLoginFormValues {
  login: string;
  password: string;
}

interface LoginError {
  field?: keyof AdminLoginFormValues;
  message: string;
}

interface FormFieldProps {
  children: React.ReactNode;
  label: string;
  required?: boolean;
}

const initialValues: AdminLoginFormValues = {
  login: "",
  password: "",
};

export const AdminLoginForm = () => {
  const [isHydrated, setIsHydrated] = useState(false);
  const [values, setValues] = useState<AdminLoginFormValues>(initialValues);
  const [error, setError] = useState<LoginError | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("reason") === "session_expired") {
      clearStoredAdminAuth();
    }
    setIsHydrated(true);
  }, []);

  const isBusy = !isHydrated || isPending;

  const handleChange = (field: keyof AdminLoginFormValues, value: string): void => {
    if (error && (!error.field || error.field === field)) setError(null);
    setValues((currentValues) => ({
      ...currentValues,
      [field]: value,
    }));
  };

  const validationError = validateForm(values);
  const handleSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();

    if (isBusy) return;
    if (validationError) {
      setError(validationError);
      const input = event.currentTarget.elements.namedItem(validationError.field);
      if (input instanceof HTMLInputElement) input.focus();
      return;
    }

    startTransition(async () => {
      try {
        setError(null);
        const login = values.login.trim().toLowerCase();

        const response = await adminAuthApi.login({
          login: login.includes("@") || login === "admin" ? login : normalizePhoneNumber(login),
          password: values.password,
        });

        storeAdminAuthTokens({
          accessToken: response.access_token,
          refreshToken: response.refresh_token,
          remember: true,
        });

        await adminAuthApi.getMe(response.access_token);
        const nextPath = getSafeInternalPath(new URLSearchParams(window.location.search).get("next"), ROUTES.ADMIN_DASHBOARD);
        const pathname = new URL(nextPath, window.location.origin).pathname;
        const destination = (pathname === "/admin" || pathname.startsWith("/admin/")) && pathname !== ROUTES.ADMIN_LOGIN
          ? nextPath : ROUTES.ADMIN_DASHBOARD;
        window.location.assign(destination);
      } catch (cause) {
        setError({ message: getAuthErrorMessage(cause) });
      }
    });
  };

  return (
    <form
      aria-busy={isBusy}
      className="relative -mt-5 w-full rounded-t-[1.5rem] bg-white px-6 py-7 sm:px-9 sm:py-8"
      onSubmit={handleSubmit}
    >
      <div className="space-y-4">
        <FormField label="Почта или телефон" required>
          <div className="group relative flex h-12 items-center rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 transition-all duration-200 hover:border-slate-300 hover:bg-white focus-within:border-accent-primary focus-within:bg-white focus-within:ring-4 focus-within:ring-accent-primary/10">
            <input
              className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 outline-none"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              disabled={isBusy}
              aria-invalid={error?.field === "login"}
              aria-describedby={error?.field === "login" ? "admin-login-error" : undefined}
              onBlur={() => { if (validationError?.field === "login") setError(validationError); }}
              name="login"
              placeholder="Почта или номер"
              type="text"
              value={values.login}
              onChange={(event) => handleChange("login", event.target.value)}
            />
            <UserRound className="text-slate-400 transition-colors group-focus-within:text-accent-primary shrink-0" size={18} />
          </div>
          {error?.field === "login" && (
            <span id="admin-login-error" role="alert" className="mt-1 block text-xs text-rose-700">{error.message}</span>
          )}
        </FormField>

        <FormField label="Пароль" required>
          <div className="group relative flex h-12 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 transition-all duration-200 hover:border-slate-300 hover:bg-white focus-within:border-accent-primary focus-within:bg-white focus-within:ring-4 focus-within:ring-accent-primary/10">
            <input
              className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 outline-none"
              autoComplete="current-password"
              disabled={isBusy}
              aria-invalid={error?.field === "password"}
              aria-describedby={error?.field === "password" ? "admin-login-error" : undefined}
              name="password"
              placeholder="Введите пароль"
              type={showPassword ? "text" : "password"}
              value={values.password}
              onChange={(event) => handleChange("password", event.target.value)}
            />
            <button
              className="-mr-3 grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl text-text-muted hover:text-accent-primary"
              type="button"
              disabled={isBusy}
              onClick={() => setShowPassword((isVisible) => !isVisible)}
              aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"}
            >
              {showPassword ? <Eye size={18} /> : <EyeOff size={18} />}
            </button>
          </div>
          {error?.field === "password" && (
            <span id="admin-login-error" role="alert" className="mt-1 block text-xs text-rose-700">{error.message}</span>
          )}
        </FormField>
      </div>

      {/* Сообщения об ошибках */}
      {error && !error.field ? (
        <div id="admin-login-error" role="alert" className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200/80 bg-rose-50/80 px-3.5 py-2.5 text-xs font-medium text-rose-700 animate-in fade-in slide-in-from-top-1">
          <AlertCircle className="size-4 shrink-0 text-rose-500" />
          <span>{error.message}</span>
        </div>
      ) : null}

      <button
        className={cn(
          "mt-6 flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-accent-primary text-base font-bold text-accent-contrast transition hover:bg-accent-hover disabled:opacity-70",
          isPending && "cursor-wait opacity-80",
        )}
        type="submit"
        disabled={isBusy || !!validationError}
      >
        {isPending ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            <span>Вход...</span>
          </>
        ) : (
          "Войти"
        )}
      </button>
    </form>
  );
};

const FormField = ({ children, label, required = false }: FormFieldProps) => {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-semibold text-text-primary">
        {label} {required ? <span className="text-rose-500">*</span> : null}
      </span>
      {children}
    </label>
  );
};

const validateForm = (values: AdminLoginFormValues): Required<LoginError> | null => {
  const login = values.login.trim();
  if (login.length < 3) {
    return { field: "login", message: "Введите email или телефон." };
  }
  if (login.includes("@") ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(login) : login.toLowerCase() !== "admin" && !isStaffPhone(login)) {
    return { field: "login", message: "Проверьте email или телефон." };
  }

  if (!values.password.trim()) {
    return { field: "password", message: "Введите пароль." };
  }

  return null;
};

const getAuthErrorMessage = (error: unknown): string => {
  if (error instanceof AdminApiError && error.status === 422) {
    return "Проверьте формат email, телефона и пароля.";
  }

  if (error instanceof AdminApiError && error.status === 403) {
    return "У этой учетной записи нет доступа к админке.";
  }

  return "Не удалось войти. Проверьте email, телефон или пароль.";
};
