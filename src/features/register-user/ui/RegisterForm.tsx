"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, Loader2, LockKeyhole, Mail, Phone, UserRound } from "lucide-react";
import { authApi } from "@/entities/auth";
import { useDynamicStoreInfo } from "@/entities/settings";
import { ApiError, extractErrorMessage } from "@/shared/api";
import { isValidPassword } from "@/shared/lib/password";
import { PasswordRequirements } from "@/shared/ui/PasswordRequirements";
import { PhoneInput } from "@/shared/ui/phone-input";
import { formatPhoneMask, isValidPhone, normalizePhoneNumber } from "@/shared/lib/format/phone";
import { cn, registrationLabels, ROUTES, type RegistrationMethod } from "@/shared/config";



export interface RegisterDraftData {
  name: string;
  phone: string;
  email: string;
  password: string;
  agreement: boolean;
  marketingConsent: boolean;
  method?: RegistrationMethod;
  callPhone?: string | null;
  backupCallPhone?: string | null;
  challengeId?: string | null;
  expiresAt?: number;
  resendAt?: number;
  closedReason?: string;
}

const initialValues: RegisterDraftData & { confirmPassword: string } = {
  name: "",
  phone: "",
  email: "",
  password: "",
  confirmPassword: "",
  agreement: false,
  marketingConsent: false,
};

export const RegisterForm = () => {
  const { settings } = useDynamicStoreInfo();
  const [values, setValues] = useState(initialValues);
  const sending = useRef(false);
  const methods = settings?.registration_verification_methods ?? [];
  const method = values.method && methods.includes(values.method) ? values.method : methods[0];
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next");
  const loginHref = `${ROUTES.LOGIN}?mode=form${nextPath ? `&next=${encodeURIComponent(nextPath)}` : ""}`;

  // Restore draft from sessionStorage if user clicked "back"
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = sessionStorage.getItem("grocery_reg_draft");
      if (saved) {
        const parsed = JSON.parse(saved);
        setValues((prev) => ({
          ...prev,
          method: parsed.method,
          name: parsed.name || "",
          phone: parsed.phone ? formatPhoneMask(parsed.phone) : "",
          email: parsed.email || "",
          password: parsed.password || "",
          confirmPassword: parsed.password || "",
          agreement: parsed.agreement ?? false,
          marketingConsent: parsed.marketingConsent ?? false,
        }));
      }
    } catch {
      // Ignore storage errors
    }
    setIsReady(true);
  }, []);

  const handleChange = (field: string, value: any): void => {
    setValues((currentValues) => ({
      ...currentValues,
      [field]: value,
    }));
    if (field === "phone" || field === "method") setPhoneError(null);
    setErrorMessage(null);
  };

  const [editing, setEditing] = useState<"password" | "repeat" | null>(null);
  const passwordValid = isValidPassword(values.password);
  const hasConfirmPassword = values.confirmPassword.length > 0;
  const passwordsMatch = values.password === values.confirmPassword;
  const showPasswordMismatch = !editing && hasConfirmPassword && !passwordsMatch;

  // Check if all fields are valid for button activation
  const isPhoneComplete = isValidPhone(values.phone);
  const isEmailValid = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(values.email.trim());
  const isFormComplete =
    values.name.trim().length >= 2 &&
    isPhoneComplete &&
    isEmailValid &&
    passwordValid &&
    passwordsMatch &&
    values.agreement;

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!method || sending.current) return;

    const form = event.currentTarget;
    const name = ((form.elements.namedItem("name") as HTMLInputElement)?.value || values.name).trim();
    const phone = (form.elements.namedItem("phone") as HTMLInputElement)?.value || values.phone;
    const email = ((form.elements.namedItem("email") as HTMLInputElement)?.value || values.email).trim().toLowerCase();
    const password = (form.elements.namedItem("password") as HTMLInputElement)?.value || values.password;
    const confirmPassword = (form.elements.namedItem("confirmPassword") as HTMLInputElement)?.value || values.confirmPassword;
    const agreement = (form.querySelector("#reg-agreement") as HTMLInputElement)?.checked ?? values.agreement;
    const marketingConsent = (form.querySelector("#reg-marketing") as HTMLInputElement)?.checked ?? values.marketingConsent;

    const emailValid = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(email);

    if (name.length < 2) {
      setErrorMessage("Имя должно содержать минимум 2 символа.");
      return;
    }
    if (!isValidPhone(phone)) {
      setPhoneError("Введите номер телефона полностью в формате +7 (___) ___-__-__.");
      return;
    }
    if (!emailValid) {
      setErrorMessage("Электронная почта обязательна для регистрации. Укажите корректный email.");
      return;
    }
    if (!isValidPassword(password)) {
      setErrorMessage("Проверьте требования к паролю.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage("Пароли не совпадают. Пожалуйста, проверьте введённые данные.");
      return;
    }
    if (!agreement) {
      setErrorMessage("Необходимо принять соглашение на обработку персональных данных.");
      return;
    }

    try {
      sending.current = true;
      setIsPending(true);
      setPhoneError(null);
      setErrorMessage(null);

      const cleanPhone = normalizePhoneNumber(phone);

      const otp = await authApi.sendRegisterOtp({
        email,
        phone: cleanPhone,
        verification_method: method,
      });

      const draft: RegisterDraftData = {
        name,
        phone: cleanPhone,
        email,
        password,
        agreement,
        marketingConsent,
        method: otp.verification_method,
        callPhone: otp.call_phone,
        backupCallPhone: otp.backup_call_phone ?? null,
        challengeId: otp.challenge_id,
        expiresAt: Date.now() + otp.expires_in * 1000,
        resendAt: Date.now() + otp.cooldown_seconds * 1000,
      };
      if (typeof window !== "undefined") {
        sessionStorage.setItem("grocery_reg_draft", JSON.stringify(draft));
      }

      router.push(ROUTES.REGISTER_VERIFY);
    } catch (err) {
      sending.current = false;
      const message = extractErrorMessage(err, "Не удалось запросить подтверждение регистрации.");
      const detail = err instanceof ApiError ? err.data?.detail : null;
      if (Array.isArray(detail) && detail[0]?.loc?.at(-1) === "phone") {
        setPhoneError(message);
      } else {
        setErrorMessage(message);
      }
      setIsPending(false);
    }
  };

  return (
    <form
      className="space-y-5 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xl shadow-slate-900/5 sm:p-10"
      onSubmit={handleSubmit}
      noValidate
    >
      <div>
        <h1 className="text-xl font-bold text-slate-900">Создание аккаунта</h1>
        <p className="mt-1 text-xs text-slate-500">Заполните данные для начисления кэшбэка и быстрой доставки</p>
      </div>

      <div className="space-y-3.5">
        <div>
          <label htmlFor="register-user-name" className="block text-xs font-bold text-slate-700 mb-1">
            Ваше имя <span className="text-rose-500">*</span>
          </label>
          <div className="flex items-center rounded-xl border border-slate-200 bg-white px-3.5 focus-within:border-emerald-500 focus-within:ring-4 focus-within:ring-emerald-500/10 transition-all">
            <UserRound size={17} className="text-slate-400 mr-2.5 shrink-0" />
            <input
              disabled={!isReady}
              type="text"
              required
              id="register-user-name"
              name="name"
              placeholder="Иван Иванов"
              value={values.name}
              onChange={(e) => handleChange("name", e.target.value)}
              className="h-11 w-full bg-white text-sm font-medium text-slate-800 placeholder:text-slate-400 outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="register-user-phone" className="block text-xs font-bold text-slate-700 mb-1">
            Номер телефона <span className="text-rose-500">*</span>
          </label>
          <div className="flex items-center rounded-xl border border-slate-200 bg-white px-3.5 focus-within:border-emerald-500 focus-within:ring-4 focus-within:ring-emerald-500/10 transition-all">
            <Phone size={17} className="text-slate-400 mr-2.5 shrink-0" />
            <PhoneInput
              disabled={!isReady}
              required
              id="register-user-phone"
              aria-invalid={Boolean(phoneError)}
              aria-describedby={phoneError ? "register-phone-error" : undefined}
              value={values.phone}
              onChange={(value) => handleChange("phone", value)}
              className="h-11 w-full rounded-none border-0 bg-white px-0 text-sm font-medium text-slate-800 placeholder:text-slate-400 outline-none"
            />
          </div>
          {phoneError && (
            <p id="register-phone-error" role="alert" className="mt-1 text-xs font-semibold text-rose-600">
              {phoneError}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="register-user-email" className="block text-xs font-bold text-slate-700 mb-1">
            Электронная почта <span className="text-rose-500">*</span>
          </label>
          <div className="flex items-center rounded-xl border border-slate-200 bg-white px-3.5 focus-within:border-emerald-500 focus-within:ring-4 focus-within:ring-emerald-500/10 transition-all">
            <Mail size={17} className="text-slate-400 mr-2.5 shrink-0" />
            <input
              disabled={!isReady}
              type="email"
              required
              id="register-user-email"
              name="email"
              placeholder="ivan@example.com"
              value={values.email}
              onChange={(e) => handleChange("email", e.target.value)}
              className="h-11 w-full bg-white text-sm font-medium text-slate-800 placeholder:text-slate-400 outline-none"
            />
          </div>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <label htmlFor="register-user-password" className="block text-xs font-bold text-slate-700 mb-1">
              Пароль <span className="text-rose-500">*</span>
            </label>
            <div className="flex items-center rounded-xl border border-slate-200 bg-white px-3.5 focus-within:border-emerald-500 focus-within:ring-4 focus-within:ring-emerald-500/10 transition-all">
              <LockKeyhole size={17} className="text-slate-400 mr-2.5 shrink-0" />
              <input
                disabled={!isReady}
                type={showPassword ? "text" : "password"}
                required
                id="register-user-password"
                name="password"
                onFocus={() => setEditing("password")}
                onBlur={() => setEditing(null)}
                aria-invalid={editing !== "password" && !!values.password && !passwordValid}
                aria-describedby="register-password-hint"
                autoComplete="new-password"
                placeholder="Введите пароль"
                value={values.password}
                onChange={(e) => handleChange("password", e.target.value)}
                className="h-11 w-full bg-white text-sm font-medium text-slate-800 placeholder:text-slate-400 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((p) => !p)}
                aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"}
                className="text-slate-400 hover:text-slate-600 p-1 shrink-0 cursor-pointer"
              >
                {showPassword ? <Eye size={16} /> : <EyeOff size={16} />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="register-user-confirmPassword" className="block text-xs font-bold text-slate-700 mb-1">
              Повторите пароль <span className="text-rose-500">*</span>
            </label>
            <div className="flex items-center rounded-xl border border-slate-200 bg-white px-3.5 transition-all focus-within:border-emerald-500 focus-within:ring-4 focus-within:ring-emerald-500/10">
              <LockKeyhole size={17} className={cn("mr-2.5 shrink-0", showPasswordMismatch ? "text-rose-400" : "text-slate-400")} />
              <input
                disabled={!isReady}
                type={showConfirmPassword ? "text" : "password"}
                required
                id="register-user-confirmPassword"
                name="confirmPassword"
                autoComplete="new-password"
                onFocus={() => setEditing("repeat")}
                onBlur={() => setEditing(null)}
                aria-invalid={showPasswordMismatch}
                placeholder="Повторите пароль"
                value={values.confirmPassword}
                onChange={(e) => handleChange("confirmPassword", e.target.value)}
                className="h-11 w-full bg-white text-sm font-medium text-slate-800 placeholder:text-slate-400 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((p) => !p)}
                aria-label={showConfirmPassword ? "Скрыть повтор пароля" : "Показать повтор пароля"}
                className="text-slate-400 hover:text-slate-600 p-1 shrink-0 cursor-pointer"
              >
                {showConfirmPassword ? <Eye size={16} /> : <EyeOff size={16} />}
              </button>
            </div>
            {showPasswordMismatch ? (
              <p className="mt-1 text-xs font-semibold text-rose-600 animate-in fade-in-0 duration-150">
                Пароли не совпадают
              </p>
            ) : null}
          </div>
        </div>
        <PasswordRequirements id="register-password-hint" password={values.password} />
      </div>

      <div className="space-y-3 pt-1">
        <div className="flex items-start gap-2.5">
          <input
            disabled={!isReady}
            type="checkbox"
            id="reg-agreement"
            required
            checked={values.agreement}
            onChange={(e) => handleChange("agreement", e.target.checked)}
            className="mt-1 size-4 rounded border-slate-300 text-emerald-600 accent-emerald-600 cursor-pointer"
          />
          <label htmlFor="reg-agreement" className="text-xs text-slate-600 leading-normal cursor-pointer select-none">
            <span className="text-rose-500 font-bold">* </span>
            Я даю{" "}
            <Link href={ROUTES.PERSONAL_DATA_CONSENT} className="text-emerald-600 font-semibold underline hover:text-emerald-700">
              согласие на обработку персональных данных
            </Link>{" "}
            и принимаю{" "}
            <Link href={ROUTES.OFFER} className="text-emerald-600 font-semibold underline hover:text-emerald-700">
              публичную оферту
            </Link>
          </label>
        </div>

        <div className="flex items-start gap-2.5">
          <input
            disabled={!isReady}
            type="checkbox"
            id="reg-marketing"
            checked={values.marketingConsent}
            onChange={(e) => handleChange("marketingConsent", e.target.checked)}
            className="mt-1 size-4 rounded border-slate-300 text-emerald-600 accent-emerald-600 cursor-pointer"
          />
          <label htmlFor="reg-marketing" className="text-xs text-slate-500 leading-normal cursor-pointer select-none">
            Согласен получать информацию о скидках, персональных акциях и промокодах (38-ФЗ)
          </label>
        </div>
      </div>

      {methods.length > 1 && (
        <fieldset disabled={!isReady || isPending} className="space-y-2">
          <legend className="text-xs font-bold text-slate-700">Способ подтверждения</legend>
          {methods.map((option) => (
            <label key={option} className={cn(
              "flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-sm font-semibold",
              method === option ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-slate-200 text-slate-700",
            )}>
              <input type="radio" name="verification_method" value={option} checked={method === option}
                onChange={() => handleChange("method", option)} className="size-4 accent-emerald-700" />
              {option === "email" ? <Mail size={17} /> : <Phone size={17} />}
              {registrationLabels[option]}
            </label>
          ))}
          {method === "call" && <p className="text-xs text-slate-500">На следующем шаге покажем номер, на который нужно позвонить.</p>}
        </fieldset>
      )}

      {errorMessage ? (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-semibold text-rose-700 animate-in fade-in-0 duration-150">
          {errorMessage}
        </div>
      ) : null}

      <button
        type="submit"
        disabled={!isReady || !method || !isFormComplete || isPending}
        className={cn(
          "flex h-12 w-full items-center justify-center gap-2 rounded-xl text-xs font-extrabold uppercase tracking-wider text-white shadow-lg transition-all",
          isFormComplete && !isPending
            ? "bg-gradient-to-r from-emerald-600 to-teal-700 shadow-emerald-600/20 hover:from-emerald-700 hover:to-teal-800 hover:shadow-emerald-600/30 active:scale-[0.99] cursor-pointer"
            : "bg-slate-300 text-slate-500 cursor-not-allowed shadow-none opacity-60"
        )}
      >
        {isPending ? (
          <>
            <Loader2 size={16} className="animate-spin" />
            <span>{method === "call" ? "Получаем номер…" : "Отправляем код…"}</span>
          </>
        ) : (
          <>
            <span>{method === "call" ? "Получить номер для звонка" : "Получить код"}</span>
            <ArrowRight size={15} />
          </>
        )}
      </button>

      <div className="border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
        Уже есть аккаунт?{" "}
        <Link href={loginHref} className="font-bold text-emerald-600 hover:text-emerald-700 hover:underline">
          Войти
        </Link>
      </div>
    </form>
  );
};
