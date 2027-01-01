"use client";

import { useFormChanges, saveInTransition } from "@/shared/lib/useFormChanges";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Check, Eye, EyeOff, LockKeyhole } from "lucide-react";
import { authApi } from "@/entities/auth";
import { isValidPassword } from "@/shared/lib/password";
import { cn, ROUTES } from "@/shared/config";
import { extractErrorMessage } from "@/shared/api";
import { clearStoredAuth, getStoredAccessToken } from "@/shared/ui/auth-guard";

interface ChangePasswordFormValues {
  currentPassword: string;
  newPassword: string;
  newPasswordConfirm: string;
}

type PasswordFieldName = keyof ChangePasswordFormValues;

const initialValues: ChangePasswordFormValues = {
  currentPassword: "",
  newPassword: "",
  newPasswordConfirm: "",
};

export const ChangePasswordForm = ({ first = false } = {}) => {
  const changes = useFormChanges(null);
  const [values, setValues] = useState<ChangePasswordFormValues>(initialValues);
  const [visibleFields, setVisibleFields] = useState<Record<PasswordFieldName, boolean>>({
    currentPassword: false,
    newPassword: false,
    newPasswordConfirm: false,
  });
  const [errors, setErrors] = useState<Partial<Record<PasswordFieldName, string>>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [isPending, startTransition] = useTransition();

  const handleChange = (field: PasswordFieldName, value: string): void => {
    setErrorMessage(null);
    setErrors((previous) => {
      const next = { ...previous };
      delete next[field];
      if (field === "newPassword") delete next.newPasswordConfirm;
      return next;
    });
    setValues((currentValues) => ({
      ...currentValues,
      [field]: value,
    }));
  };

  const handleToggleVisibility = (field: PasswordFieldName): void => {
    setVisibleFields((currentFields) => ({
      ...currentFields,
      [field]: !currentFields[field],
    }));
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const issues = validateForm(values, first);
    setErrors(issues);

    if (Object.keys(issues).length) {
      setErrorMessage(null);
      setIsSuccess(false);
      return;
    }

    return saveInTransition(startTransition, async () => {
      try {
        setErrorMessage(null);

        const accessToken = getStoredAccessToken();

        await authApi.changePassword(
          {
            ...(!first && { current_password: values.currentPassword }),
            new_password: values.newPassword,
            new_password_confirm: values.newPasswordConfirm,
          },
          accessToken,
        );

        clearStoredAuth();
        setValues(initialValues);
        setIsSuccess(true);
        return true;
      } catch (error: unknown) {
        const message = extractErrorMessage(error, "Не удалось изменить пароль. Проверьте старый пароль и попробуйте снова.");
        if (!first && message === "Текущий пароль указан неверно") setErrors({ currentPassword: message });
        else if (message === "Новый пароль не должен совпадать со старым") setErrors({ newPassword: message });
        else setErrorMessage(message);
        setIsSuccess(false);
      }
    });
  };

  return (
    <div className="mx-auto max-w-[790px]">
      <form {...changes.bindings}
        hidden={isSuccess}
        className="border-border bg-bg-primary space-y-8 rounded-lg border p-6 shadow-[0_14px_42px_rgb(28_43_22/0.08)] md:p-12"
        onSubmit={changes.submit(handleSubmit)}
      >
        {!first && <PasswordField
          label="Старый пароль"
          name="current_password"
          error={errors.currentPassword}
          value={values.currentPassword}
          isVisible={visibleFields.currentPassword}
          onChange={(value) => handleChange("currentPassword", value)}
          onToggleVisibility={() => handleToggleVisibility("currentPassword")}
        />}

        <PasswordField
          hint="Минимум 8 символов, хотя бы одна цифра, заглавная и строчная буквы."
          label="Новый пароль"
          name="new_password"
          error={errors.newPassword}
          value={values.newPassword}
          isVisible={visibleFields.newPassword}
          onChange={(value) => handleChange("newPassword", value)}
          onToggleVisibility={() => handleToggleVisibility("newPassword")}
        />

        <PasswordField
          label="Подтверждение нового пароля"
          name="new_password_confirm"
          error={errors.newPasswordConfirm}
          value={values.newPasswordConfirm}
          isVisible={visibleFields.newPasswordConfirm}
          onChange={(value) => handleChange("newPasswordConfirm", value)}
          onToggleVisibility={() => handleToggleVisibility("newPasswordConfirm")}
        />

        {!first && <div className="flex items-center justify-end">
          <Link
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline transition"
            href={ROUTES.FORGOT_PASSWORD}
          >
            Забыли старый пароль? Восстановление пароля
          </Link>
        </div>}

        {errorMessage ? (
          <p role="alert" className="text-error rounded-lg bg-red-50 px-4 py-3 text-sm">{errorMessage}</p>
        ) : null}

        <button
          className={cn(
            "bg-accent-primary text-accent-contrast hover:bg-accent-hover h-16 w-full rounded-lg text-lg font-bold transition disabled:cursor-not-allowed disabled:opacity-65",
            isPending && "cursor-wait opacity-75",
          )}
          type="submit"
          disabled={isPending || Object.keys(validateForm(values, first)).length > 0}
        >
          {isPending ? "Сохраняем…" : first ? "Задать пароль" : "Изменить пароль"}
        </button>
      </form>

      {isSuccess ? (
        <div role="status" className="border-success/25 bg-bg-secondary flex flex-col items-start gap-4 rounded-lg border p-4 sm:flex-row sm:items-center sm:gap-7 sm:p-8 md:p-10">
          <span className="bg-success text-accent-contrast grid size-16 shrink-0 place-items-center rounded-full">
            <Check size={38} />
          </span>
          <div>
            <p className="text-text-primary text-lg font-bold">Пароль успешно изменён</p>
            <p className="text-text-secondary mt-3">
              Теперь вы можете войти в аккаунт с новым паролем.
            </p>
            <Link
              className="text-accent-primary hover:text-accent-hover mt-5 inline-block font-bold transition"
              href={`${ROUTES.LOGIN}?mode=form`}
            >
              Войти с новым паролем
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
};

interface PasswordFieldProps {
  error?: string | undefined;
  label: string;
  name: string;
  value: string;
  isVisible: boolean;
  hint?: string;
  onChange: (value: string) => void;
  onToggleVisibility: () => void;
}

const PasswordField = ({
  error,
  hint,
  isVisible,
  label,
  name,
  onChange,
  onToggleVisibility,
  value,
}: PasswordFieldProps) => {
  return (
    <label className="block">
      <span className="mb-3 block text-sm font-bold">
        {label} <span className="text-error">*</span>
      </span>
      <span className="border-border focus-within:border-accent-primary flex h-14 items-center gap-3 rounded-lg border px-4 transition">
        <input
          className="placeholder:text-text-muted min-w-0 flex-1 bg-transparent text-sm outline-none"
          autoComplete={name === "current_password" ? "current-password" : "new-password"}
          name={name}
          aria-invalid={!!error}
          placeholder="Введите пароль"
          type={isVisible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <LockKeyhole className="text-text-muted shrink-0" size={19} />
        <button
          className="text-text-muted hover:text-text-primary shrink-0 transition"
          type="button"
          onClick={onToggleVisibility}
          aria-label={isVisible ? "Скрыть пароль" : "Показать пароль"}
        >
          {isVisible ? <Eye size={19} /> : <EyeOff size={19} />}
        </button>
      </span>
      {error ? <span role="alert" className="mt-1 block text-sm text-red-700">{error}</span> : null}
      {hint && !error ? <span className="text-text-secondary mt-3 block text-sm">{hint}</span> : null}
    </label>
  );
};

const validateForm = (values: ChangePasswordFormValues, first: boolean) => {
  const errors: Partial<Record<PasswordFieldName, string>> = {};
  if (!first && !values.currentPassword.trim()) {
    errors.currentPassword = "Введите старый пароль.";
  }

  if (!isValidPassword(values.newPassword)) {
    errors.newPassword = "Минимум 8 символов, хотя бы одна цифра, заглавная и строчная буквы.";
  }

  if (!errors.newPassword && values.currentPassword === values.newPassword) {
    errors.newPassword = "Новый пароль должен отличаться от старого.";
  }

  if (values.newPassword !== values.newPasswordConfirm) {
    errors.newPasswordConfirm = "Пароли не совпадают.";
  }

  return errors;
};
