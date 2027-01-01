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
import { isCustomerContact, normalizePhoneNumber } from "@/shared/lib/format/phone";
import { isValidPassword } from "@/shared/lib/password";
import { isAppStandalone } from "@/shared/lib/pwa-install";
import { safeSessionStorage } from "@/shared/lib/safe-storage";
import { getSafeInternalPath } from "@/shared/lib/safe-redirect";
import { getStoredAccessToken, storeAuthTokens } from "@/shared/ui";
import { CallDestination } from "@/shared/ui/CallDestination";
import { AccessMethods } from "./AccessMethods";
import {
  buttonClass,
  Code,
  inputClass,
  linkClass,
  Password,
  Phone,
} from "./Controls";
import { PersonalDetails } from "./PersonalDetails";

type Mode = "login" | "registration" | "recovery";
type Step = "start" | "confirm" | "bind" | "register" | "recovery" | "done";
const pendingCode = "grocery_pending_code";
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
  const restored = useRef(false);
  const checkCall = useRef<(() => void) | null>(null);
  const [checking, setChecking] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [expiresIn, setExpiresIn] = useState(0);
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

  useEffect(() => {
    if (!channel || !policy || restored.current) return;
    restored.current = true;
    const saved = safeSessionStorage.getItem(pendingCode);
    if (!saved) return;
    try {
      const data = JSON.parse(saved);
      const elapsed = Math.floor((Date.now() - data.sent) / 1000);
      const lifetime = data.ttl - elapsed;
      if (
        (data.method === "sms" || data.method === "email") &&
        data.channel === channel && data.page === pageMode &&
        (policy[pageMode].includes(data.method) ||
          (pageMode === "login" && policy.registration.includes(data.method))) &&
        typeof data.login === "string" && typeof data.id === "string" &&
        Number.isFinite(lifetime) && elapsed >= 0 && lifetime > 0 &&
        Number.isFinite(data.cooldown)
      ) {
        const cooldown = Math.max(0, data.cooldown - elapsed);
        setSelected(data.method);
        if (data.method === "sms") setPhone(data.login);
        else setEmail(data.login);
        setExpiresIn(lifetime);
        setRemaining(cooldown);
        setChallenge({ challenge_id: data.id, call_phone: null, expires_in: lifetime, resend_after_seconds: cooldown });
        setStep("confirm");
        return;
      }
    } catch {
      // Ignore an unreadable draft and start with a new code.
    }
    safeSessionStorage.removeItem(pendingCode);
  }, [channel, pageMode, policy]);

  const reset = useCallback(() => {
    safeSessionStorage.removeItem(pendingCode);
    setError("");
    setPassword("");
    setTicket("");
    setCode("");
    setChallenge(undefined);
    setSelected((value) => (value === "sms" || value === "call" ? undefined : value));
    setStep("start");
  }, []);
  const proceed = useCallback((result: AccessResult) => {
    safeSessionStorage.removeItem(pendingCode);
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
    if (step !== "confirm" || !challenge) return;
    const started = Date.now();
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - started) / 1000);
      const cooldown = Math.max(0, (challenge.resend_after_seconds ?? 60) - elapsed);
      const lifetime = Math.max(0, challenge.expires_in - elapsed);
      setRemaining(cooldown);
      setExpiresIn(lifetime);
      if (!lifetime) safeSessionStorage.removeItem(pendingCode);
      if (!cooldown && !lifetime) clearInterval(timer);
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
        <Link prefetch={false} className={buttonClass} href={ROUTES.LOGIN + next}>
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
    if (!response.call_phone) {
      safeSessionStorage.setItem(pendingCode, JSON.stringify({
        method: via, page: pageMode, channel, login, id: response.challenge_id,
        sent: Date.now(), ttl: response.expires_in, cooldown: response.resend_after_seconds ?? 60,
      }));
    }
    setSelected(via);
    setChallenge(response);
    setCode("");
    setRemaining(response.resend_after_seconds ?? 60);
    setExpiresIn(response.expires_in);
    setStep("confirm");
  };
  const ready = step === "start"
    ? (byEmail ? login.includes("@") && isCustomerContact(login) : /^\+7\d{10}$/.test(login)) && (!withPassword || !!password.trim())
    : step === "confirm"
      ? !!challenge && expiresIn > 0 && (!!challenge.call_phone || /^\d{6}$/.test(code))
      : step === "bind" ? !!password.trim() : step === "recovery" && isValidPassword(password);
  const submit = async (via: LoginMethod) => {
    if (!ready) return;
    if (step === "confirm" && challenge) {
      if (!challenge.call_phone && expiresIn > 0)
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

  const contactError = step === "start" && (!withPassword || error === "Введите полный номер телефона") ? error : "";
  const passwordError = (step === "start" && withPassword && !contactError) || step === "bind" || step === "recovery" ? error : "";
  const codeError = step === "confirm" && challenge && !challenge.call_phone ? error : "";

  return (
    <section
      className="mx-auto w-full max-w-md rounded-3xl bg-white py-6 text-slate-900 lg:max-w-none lg:border lg:border-slate-200 lg:p-8 lg:shadow-lg lg:shadow-slate-900/5"
      onChange={() => setError("")}
    >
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
          <Link prefetch={false} className={buttonClass} href={ROUTES.LOGIN + next}>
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
            if (ready) void run(() => submit(choice));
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
                    aria-invalid={!!contactError}
                    autoComplete="email"
                    placeholder="name@example.ru"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                  {contactError && <span role="alert" className="mt-1 block text-sm text-red-700">{contactError}</span>}
                </label>
              ) : (
                <Phone error={contactError} value={phone} change={setPhone} />
              )}
              {withPassword && <Password error={passwordError} value={password} change={setPassword} />}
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
                <CallDestination key={challenge.challenge_id} number={challenge.call_phone} backup={challenge.backup_call_phone} />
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
                <Code error={codeError} value={code} change={setCode} />
                <p className="text-center text-sm tabular-nums text-slate-600">
                  {expiresIn > 0
                    ? "Код действует ещё " + expiresIn + " с"
                    : "Срок действия кода истёк. Запросите новый код."}
                </p>
              </>
            ))}
          {step === "bind" && (
            <>
              <h1 className="text-2xl font-bold">Подтвердите профиль</h1>
              <p className="text-sm text-slate-600">
                Этот контакт указан в существующем профиле. Для привязки введите пароль от него.
              </p>
              <Password error={passwordError} value={password} change={setPassword} />
            </>
          )}
          {step === "recovery" && (
            <>
              <h1 className="text-2xl font-bold">Задайте новый пароль</h1>
              <Password error={passwordError} create value={password} change={setPassword} />
            </>
          )}
          {error && !contactError && !passwordError && !codeError && (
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
                    disabled={busy || !ready}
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
                disabled={busy || !ready}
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
                  <Link prefetch={false} className={linkClass} href={ROUTES.LOGIN + next}>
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
                  <Link prefetch={false} className={linkClass} href={ROUTES.REGISTER + next}>
                    Регистрация
                  </Link>
                )
              )}
              {(withPassword || step === "bind") && policy.recovery.length > 0 && (
                <Link prefetch={false} className={linkClass} href={ROUTES.FORGOT_PASSWORD + next}>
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
