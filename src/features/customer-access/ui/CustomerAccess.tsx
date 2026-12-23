"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, MessageSquareText, PhoneCall } from "lucide-react";
import {
  authApi,
  type AccessChallenge,
  type AccessComplete,
  type AccessResult,
  type AuthResponse,
} from "@/entities/auth";
import { useStoreBranch, type PickupPointResponse } from "@/entities/delivery";
import { useStoreSettings } from "@/entities/settings";
import { extractErrorMessage, isApiErrorStatus } from "@/shared/api";
import { ROUTES, type AuthChannel, type LoginMethod } from "@/shared/config";
import { normalizePhoneNumber } from "@/shared/lib/format/phone";
import { isValidPassword } from "@/shared/lib/password";
import { isAppStandalone } from "@/shared/lib/pwa-install";
import { getSafeInternalPath } from "@/shared/lib/safe-redirect";
import { getStoredAccessToken, storeAuthTokens } from "@/shared/ui";
import { AccessMethods } from "./AccessMethods";
import {
  buttonClass,
  CallDestination,
  Code,
  inputClass,
  linkClass,
  Password,
  Phone,
} from "./Controls";
import { PersonalDetails } from "./PersonalDetails";

type Mode = "login" | "registration" | "recovery";
type Step = "start" | "confirm" | "bind" | "register" | "recovery" | "done";
const titles = {
  login: "Вход",
  registration: "Регистрация",
  recovery: "Восстановление пароля",
};

function destination() {
  return getSafeInternalPath(new URLSearchParams(location.search).get("next"), ROUTES.PROFILE);
}

function enter(result: AuthResponse) {
  storeAuthTokens({
    accessToken: result.access_token,
    refreshToken: result.refresh_token,
    remember: true,
  });
  window.location.assign(destination());
}

export function CustomerAccess({ mode: pageMode }: { mode: Mode }) {
  const [channel, setChannel] = useState<AuthChannel>();
  const settings = useStoreSettings((s) => s.settings?.customer_auth);
  const loading = useStoreSettings((s) => s.isLoading);
  const [selected, setSelected] = useState<LoginMethod>();
  const [step, setStep] = useState<Step>("start");
  const [challenge, setChallenge] = useState<AccessChallenge>();
  const checkCall = useRef<(() => void) | null>(null);
  const [checking, setChecking] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [ticket, setTicket] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [next, setNext] = useState("");

  useEffect(() => {
    if (pageMode !== "recovery" && getStoredAccessToken()) {
      window.location.replace(destination());
      return;
    }
    setChannel(isAppStandalone() ? "app" : "website");
    setNext("?next=" + encodeURIComponent(destination()));
    void useStoreSettings.getState().fetchSettings();
  }, [pageMode]);

  const policy = channel && settings?.[channel];
  const mode =
    pageMode === "login" &&
    selected === "email" &&
    policy?.registration.includes("email") &&
    !policy.login.includes("email")
      ? "registration"
      : pageMode;
  const methods: LoginMethod[] = policy?.[mode] ?? [];
  const phoneMethods = (["sms", "call"] as const).filter((m) => methods.includes(m));
  const preferred = mode === "recovery" ? methods[0] : (phoneMethods[0] ?? methods[0]);
  const method =
    selected && (step !== "start" || methods.includes(selected)) ? selected : preferred;
  const phoneStart = step === "start" && (method === "sms" || method === "call");
  const showBoth = mode === "login" && methods.length === 2;
  const bottomActions = step === "start" && mode !== "recovery" && (phoneStart || mode === "login");
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    const form = formRef.current;
    if (!bottomActions || !viewport || !form) return;
    const resize = () => {
      const inset = Math.max(0, window.innerHeight - viewport.height);
      form.style.setProperty("--access-inset", inset + "px");
    };
    resize();
    viewport.addEventListener("resize", resize);
    return () => viewport.removeEventListener("resize", resize);
  }, [bottomActions]);
  const visiblePhoneMethods =
    phoneStart && !showBoth && selected === method ? [method] : phoneMethods;
  const alternatives = methods.filter(
    (m) =>
      m !== method && !(phoneStart && visiblePhoneMethods.some((phoneMethod) => phoneMethod === m)),
  );
  const extraRegistration = policy?.registration.filter((m) => !policy.login.includes(m)) ?? [];
  const byEmail = method === "email" || method === "email_password";
  const withPassword = method === "email_password" || method === "phone_password";
  const emailSignup =
    mode === "login" &&
    method === "email_password" &&
    !(showBoth && alternatives.includes("email")) &&
    policy?.registration.includes("email");
  const login = byEmail ? email.trim().toLowerCase() : normalizePhoneNumber(phone);

  const reset = useCallback(() => {
    setError("");
    setPassword("");
    setTicket("");
    setCode("");
    setChallenge(undefined);
    setSelected((value) => (value === "sms" || value === "call" ? undefined : value));
    setStep("start");
  }, []);
  const proceed = useCallback((result: AccessResult) => {
    if ("access_token" in result) return enter(result);
    if (result.step === "pending" || result.step === "verified") return;
    setTicket(result.ticket ?? "");
    setStep(result.step);
    setPassword("");
    setCode("");
  }, []);

  useEffect(() => {
    if (step !== "confirm" || !challenge?.call_phone || busy) return;
    let active = true;
    let pending = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (!active || pending || document.hidden) return;
      clearTimeout(timer);
      pending = true;
      setChecking(true);
      setError("");
      try {
        const response = await authApi.confirmAccess({ challenge_id: challenge.challenge_id });
        if (!active) return;
        if ("step" in response && response.step === "pending") {
          if (!document.hidden) timer = setTimeout(poll, 5000);
        } else proceed(response);
      } catch (e) {
        if (!active) return;
        if ([403, 409, 410].some((status) => isApiErrorStatus(e, status))) reset();
        setError(extractErrorMessage(e, "Не удалось проверить звонок"));
      } finally {
        pending = false;
        if (active) setChecking(false);
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) clearTimeout(timer);
      else void poll();
    };
    checkCall.current = poll;
    if (!document.hidden) timer = setTimeout(poll, 5000);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      checkCall.current = null;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [challenge, step, busy, proceed, reset]);

  useEffect(() => {
    if (step !== "confirm") return;
    const until = Date.now() + (challenge?.resend_after_seconds ?? 60) * 1000;
    const timer = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setRemaining(seconds);
      if (!seconds) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [step, challenge]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await action();
    } catch (e) {
      if (isApiErrorStatus(e, 410) || (step === "confirm" && isApiErrorStatus(e, 403))) reset();
      setError(extractErrorMessage(e, "Не удалось продолжить. Попробуйте ещё раз."));
    } finally {
      setBusy(false);
    }
  }
  async function complete(fields: Omit<AccessComplete, "ticket">, store?: PickupPointResponse) {
    const response = await authApi.completeAccess({ ticket, ...fields });
    if ("access_token" in response) {
      if (store) useStoreBranch.getState().setSelectedStore(store);
      enter(response);
    } else {
      setStep("done");
      setPassword("");
    }
  }

  if (mode === "recovery" && policy && !methods.length) {
    return (
      <div className="space-y-4">
        <p>Восстановление пароля отключено. Выберите доступный способ входа.</p>
        <Link className={buttonClass} href={ROUTES.LOGIN + next}>
          Перейти ко входу
        </Link>
      </div>
    );
  }
  if (!channel || !policy || !method)
    return (
      <div role="status" className="p-6 text-sm text-slate-600">
        {!channel || loading ? (
          "Загрузка…"
        ) : (
          <button
            className={linkClass}
            onClick={() => void useStoreSettings.getState().fetchSettings(true)}
          >
            Загрузить способы входа повторно
          </button>
        )}
      </div>
    );

  const requestChallenge = async (via: LoginMethod = method) => {
    if (via === "email_password" || via === "phone_password") return;
    const response = await authApi.startAccess({
      login,
      channel,
      method: via,
      purpose: mode === "recovery" ? "recovery" : "access",
    });
    setSelected(via);
    setChallenge(response);
    setCode("");
    setRemaining(response.resend_after_seconds ?? 60);
    setStep("confirm");
  };
  const submit = async (via: LoginMethod) => {
    if (step === "confirm" && challenge) {
      if (!challenge.call_phone)
        proceed(await authApi.confirmAccess({ challenge_id: challenge.challenge_id, code }));
      return;
    }
    if (step === "bind") return complete({ current_password: password });
    if (step === "recovery") {
      if (!isValidPassword(password)) return setError("Проверьте требования к паролю");
      return complete({ password });
    }
    if (!byEmail && !/^\+7\d{10}$/.test(login)) return setError("Введите полный номер телефона");
    if (withPassword)
      return enter(await authApi.login({ login, password, channel, remember: true }));
    await requestChallenge(via);
  };

  return (
    <section className="mx-auto w-full max-w-md rounded-3xl bg-white py-6 text-slate-900 lg:max-w-none lg:border lg:border-slate-200 lg:p-8 lg:shadow-lg lg:shadow-slate-900/5">
      {step === "register" ? (
        <PersonalDetails
          byEmail={byEmail}
          required={policy.required_fields}
          busy={busy}
          error={error}
          cancel={reset}
          finish={(data, store) => void run(() => complete(data, store))}
        />
      ) : step === "done" ? (
        <div className="space-y-5">
          <h1 className="text-2xl font-bold">Пароль изменён</h1>
          <Link className={buttonClass} href={ROUTES.LOGIN + next}>
            Войти в аккаунт
          </Link>
        </div>
      ) : (
        <form
          ref={formRef}
          className={
            bottomActions
              ? "flex flex-col gap-5 max-lg:min-h-[calc(var(--auth-height)-3rem-var(--access-inset,0px))]"
              : "space-y-5"
          }
          onSubmit={(e) => {
            e.preventDefault();
            const button = (e.nativeEvent as SubmitEvent).submitter;
            const via = button instanceof HTMLButtonElement ? button.value : "";
            const choice =
              phoneStart && (via === "sms" || via === "call") && methods.includes(via)
                ? via
                : method;
            void run(() => submit(choice));
          }}
        >
          {step !== "start" && (
            <button
              className={linkClass + " flex items-center gap-2 text-sm"}
              type="button"
              disabled={busy || checking}
              onClick={reset}
            >
              <ArrowLeft size={16} /> Начать заново
            </button>
          )}
          {step === "start" && (
            <>
              <div className="space-y-2">
                <h1 className="text-2xl font-bold tracking-tight">{titles[mode]}</h1>
                {mode === "login" &&
                  phoneStart &&
                  visiblePhoneMethods.every((m) => policy.registration.includes(m)) && (
                    <p className="text-sm leading-relaxed text-slate-600">
                      Подтвердите номер телефона. Если профиля ещё нет, предложим его создать.
                    </p>
                  )}
                {mode === "login" &&
                  method === "email" &&
                  policy.registration.includes("email") && (
                    <p className="text-sm text-slate-600">
                      Подтвердите почту кодом. Если профиля ещё нет, предложим его создать.
                    </p>
                  )}
              </div>
              {byEmail ? (
                <label className="block text-sm font-medium">
                  Электронная почта
                  <input
                    className={inputClass}
                    type="email"
                    autoComplete="email"
                    placeholder="name@example.ru"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </label>
              ) : (
                <Phone
                  value={phone}
                  change={(value) => {
                    setPhone(value);
                    setError("");
                  }}
                />
              )}
              {withPassword && <Password value={password} change={setPassword} />}
            </>
          )}
          {step === "confirm" &&
            challenge &&
            (challenge.call_phone ? (
              <div className="space-y-4">
                <h1 className="text-2xl font-bold">Подтвердите номер</h1>
                <p className="text-sm text-slate-600">
                  Позвоните с номера <strong>{phone}</strong>. После звонка вернитесь на эту
                  страницу. Мы проверим звонок автоматически.
                </p>
                <CallDestination key={challenge.challenge_id} number={challenge.call_phone} />
                {!error && (
                  <p role="status" className="text-center text-sm text-slate-500">
                    {checking ? "Проверяем звонок…" : "Ожидаем звонок…"}
                  </p>
                )}
              </div>
            ) : (
              <>
                <h1 className="text-2xl font-bold">Введите код</h1>
                <p className="text-sm break-words text-slate-600">
                  Отправили 6 цифр на {byEmail ? email : phone}
                </p>
                <Code value={code} change={setCode} />
              </>
            ))}
          {step === "bind" && (
            <>
              <h1 className="text-2xl font-bold">Подтвердите профиль</h1>
              <p className="text-sm text-slate-600">
                Этот контакт указан в существующем профиле. Для привязки введите пароль от него.
              </p>
              <Password value={password} change={setPassword} />
            </>
          )}
          {step === "recovery" && (
            <>
              <h1 className="text-2xl font-bold">Задайте новый пароль</h1>
              <Password create value={password} change={setPassword} />
            </>
          )}
          {error && (
            <p
              role="alert"
              className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
            >
              {error}
            </p>
          )}
          {phoneStart ? (
            <div className={bottomActions ? "mt-auto space-y-3" : "space-y-3"}>
              {visiblePhoneMethods.map((via, i) => {
                const Icon = via === "sms" ? MessageSquareText : PhoneCall;
                return (
                  <button
                    key={via}
                    type="submit"
                    value={via}
                    className={
                      i === 0
                        ? buttonClass + " gap-2"
                        : "flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-base font-bold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50"
                    }
                    disabled={busy}
                  >
                    <Icon size={18} aria-hidden />
                    {via === "sms" ? "Получить код по СМС" : "Подтвердить звонком"}
                  </button>
                );
              })}
              {busy && (
                <p role="status" className="text-center text-sm text-slate-600">
                  Подождите…
                </p>
              )}
            </div>
          ) : (
            !(step === "confirm" && challenge?.call_phone) && (
              <button
                type="submit"
                className={bottomActions ? buttonClass + " mt-auto" : buttonClass}
                disabled={busy}
              >
                {busy
                  ? "Подождите…"
                  : step === "start"
                    ? withPassword
                      ? "Войти"
                      : "Получить код"
                    : step === "recovery"
                      ? "Сохранить пароль"
                      : "Продолжить"}
              </button>
            )
          )}
          {step === "start" && alternatives.length > 0 && (
            <AccessMethods
              title={mode === "login" ? "Другие способы входа" : "Другие способы подтверждения"}
              methods={alternatives}
              direct={showBoth}
              disabled={busy}
              onSelect={(via) => {
                reset();
                setSelected(via);
              }}
            />
          )}
          {step === "confirm" && challenge?.call_phone && (
            <button
              type="button"
              className={linkClass + " w-full text-sm"}
              disabled={busy || checking}
              onClick={() => checkCall.current?.()}
            >
              Проверить звонок
            </button>
          )}
          {step === "confirm" && (
            <button
              type="button"
              className={linkClass + " w-full text-sm disabled:text-slate-500"}
              onClick={() => void run(requestChallenge)}
              disabled={remaining > 0 || busy || checking}
            >
              {remaining > 0 ? "Повторный запрос через " + remaining + " с" : "Запросить повторно"}
            </button>
          )}
          {(step === "start" || step === "bind") && (
            <nav className="flex flex-wrap justify-center gap-3 border-t border-slate-100 pt-4 text-sm empty:hidden">
              {mode !== "login" &&
                !(
                  mode === "registration" &&
                  phoneStart &&
                  policy.login.every((m) => methods.includes(m))
                ) && (
                  <Link className={linkClass} href={ROUTES.LOGIN + next}>
                    Войти
                  </Link>
                )}
              {emailSignup && step === "start" ? (
                <button
                  type="button"
                  className={linkClass}
                  disabled={busy}
                  onClick={() => {
                    reset();
                    setSelected("email");
                  }}
                >
                  Регистрация по почте
                </button>
              ) : (
                mode === "login" &&
                (extraRegistration.length > 0 ||
                  (!phoneMethods.length && method !== "email" && !showBoth)) && (
                  <Link className={linkClass} href={ROUTES.REGISTER + next}>
                    Регистрация
                  </Link>
                )
              )}
              {(withPassword || step === "bind") && policy.recovery.length > 0 && (
                <Link className={linkClass} href={ROUTES.FORGOT_PASSWORD + next}>
                  Забыли пароль?
                </Link>
              )}
            </nav>
          )}
        </form>
      )}
    </section>
  );
}
