"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronDown, PhoneCall } from "lucide-react";
import {
  authApi,
  type AccessChallenge,
  type AccessComplete,
  type AccessResult,
  type AuthResponse,
} from "@/entities/auth";
import { useStoreBranch, type PickupPointResponse } from "@/entities/delivery";
import { useStoreSettings } from "@/entities/settings";
import { extractErrorMessage } from "@/shared/api";
import { loginLabels, ROUTES, type AuthChannel, type LoginMethod } from "@/shared/config";
import { normalizePhoneNumber } from "@/shared/lib/format/phone";
import { isValidPassword } from "@/shared/lib/password";
import { isAppStandalone } from "@/shared/lib/pwa-install";
import { getSafeInternalPath } from "@/shared/lib/safe-redirect";
import { getStoredAccessToken, storeAuthTokens } from "@/shared/ui";
import { buttonClass, Code, inputClass, linkClass, Password, Phone } from "./Controls";
import { PersonalDetails } from "./PersonalDetails";

type Mode = "login" | "registration" | "recovery";
type Step = "start" | "confirm" | "bind" | "register" | "recovery" | "done";
const titles = {
  login: "Вход в Победу",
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

export function CustomerAccess({ mode }: { mode: Mode }) {
  const [channel, setChannel] = useState<AuthChannel>();
  const settings = useStoreSettings((s) => s.settings?.customer_auth);
  const loading = useStoreSettings((s) => s.isLoading);
  const [selected, setSelected] = useState<LoginMethod>();
  const [step, setStep] = useState<Step>("start");
  const [challenge, setChallenge] = useState<AccessChallenge>();
  const [remaining, setRemaining] = useState(0);
  const [ticket, setTicket] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [consent, setConsent] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [next, setNext] = useState("");

  useEffect(() => {
    if (mode !== "recovery" && getStoredAccessToken()) {
      window.location.replace(destination());
      return;
    }
    setChannel(isAppStandalone() ? "app" : "website");
    setNext("?next=" + encodeURIComponent(destination()));
    void useStoreSettings.getState().fetchSettings();
  }, [mode]);

  const policy = channel && settings?.[channel];
  const methods: LoginMethod[] = policy?.[mode] ?? [];
  const method =
    selected && (step !== "start" || methods.includes(selected))
      ? selected
      : ((channel === "app" ? methods.find((m) => m === "call" || m === "sms") : undefined) ??
        methods[0]);
  const byEmail = method === "email" || method === "email_password";
  const withPassword = method === "email_password" || method === "phone_password";
  const canRegister =
    method && !withPassword && mode !== "recovery" && policy?.registration.includes(method);
  const login = byEmail ? email.trim().toLowerCase() : normalizePhoneNumber(phone);

  function reset() {
    setError("");
    setPassword("");
    setTicket("");
    setCode("");
    setChallenge(undefined);
    setStep("start");
  }
  const proceed = useCallback((result: AccessResult) => {
    if ("access_token" in result) return enter(result);
    if (result.step === "pending" || result.step === "verified") return;
    setTicket(result.ticket ?? "");
    setStep(result.step);
    setPassword("");
    setCode("");
  }, []);

  useEffect(() => {
    if (step !== "confirm" || !challenge?.call_phone || error) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await authApi.confirmAccess({ challenge_id: challenge.challenge_id });
        if (!active) return;
        if ("step" in response && response.step === "pending") timer = setTimeout(poll, 3000);
        else proceed(response);
      } catch (e) {
        if (active) setError(extractErrorMessage(e, "Не удалось проверить звонок"));
      }
    };
    timer = setTimeout(poll, 2500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [challenge, step, error, proceed]);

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

  const requestChallenge = async () => {
    if (withPassword) return;
    const response = await authApi.startAccess({
      login,
      channel,
      method,
      purpose: mode === "recovery" ? "recovery" : "access",
    });
    setSelected(method);
    setChallenge(response);
    setCode("");
    setRemaining(response.resend_after_seconds ?? 60);
    setStep("confirm");
  };
  const submit = async () => {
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
    if (canRegister && !consent) return setError("Дайте согласие на обработку персональных данных");
    await requestChallenge();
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
          finish={(data, store) =>
            void run(() =>
              complete(
                { ...data, agreed_to_privacy: consent, marketing_consent: marketing },
                store,
              ),
            )
          }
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
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void run(submit);
          }}
        >
          {step !== "start" && (
            <button
              className={linkClass + " flex items-center gap-2 text-sm"}
              type="button"
              disabled={busy}
              onClick={reset}
            >
              <ArrowLeft size={16} /> Начать заново
            </button>
          )}
          {step === "start" && (
            <>
              <h1 className="text-2xl font-bold tracking-tight">{titles[mode]}</h1>
              {mode === "login" && canRegister && (
                <p className="text-sm text-slate-600">
                  Если у вас ещё нет аккаунта, после подтверждения предложим создать его.
                </p>
              )}
              {methods.length > 1 && (
                <label className="relative block text-sm font-medium">
                  Способ {mode === "login" ? "входа" : "подтверждения"}
                  <select
                    value={method}
                    disabled={busy}
                    className={inputClass + " appearance-none pr-10"}
                    onChange={(e) => {
                      reset();
                      setSelected(e.target.value as LoginMethod);
                    }}
                  >
                    {methods.map((m) => (
                      <option value={m} key={m}>
                        {loginLabels[m]}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={18}
                    className="pointer-events-none absolute right-4 bottom-4 text-slate-500"
                  />
                </label>
              )}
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
                <Phone value={phone} change={setPhone} />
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
                  Позвоните с номера {phone} на номер ниже. После проверки откроется следующий
                  экран.
                </p>
                <a className={buttonClass + " gap-2"} href={"tel:" + challenge.call_phone}>
                  <PhoneCall size={18} /> {challenge.call_phone}
                </a>
                {!error && (
                  <p role="status" className="text-center text-sm text-slate-500">
                    Ожидаем звонок…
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
          {!(step === "confirm" && challenge?.call_phone) && (
            <button type="submit" className={buttonClass} disabled={busy}>
              {busy
                ? "Подождите…"
                : step === "start"
                  ? withPassword
                    ? "Войти"
                    : method === "call"
                      ? "Получить номер для звонка"
                      : "Получить код"
                  : step === "recovery"
                    ? "Сохранить пароль"
                    : "Продолжить"}
            </button>
          )}
          {step === "confirm" && (
            <button
              type="button"
              className={linkClass + " w-full text-sm disabled:text-slate-500"}
              onClick={() => void run(requestChallenge)}
              disabled={remaining > 0 || busy}
            >
              {remaining > 0 ? "Повторный запрос через " + remaining + " с" : "Запросить повторно"}
            </button>
          )}
          {step === "start" && canRegister && (
            <div className="space-y-3 text-sm leading-5 text-slate-600">
              <label className="flex items-start gap-3">
                <input
                  className="mt-0.5 size-5 shrink-0 accent-emerald-700"
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => {
                    setConsent(e.target.checked);
                    setError("");
                  }}
                />
                <span>
                  Даю{" "}
                  <Link target="_blank" className={linkClass} href={ROUTES.PERSONAL_DATA_CONSENT}>
                    согласие на обработку персональных данных
                  </Link>{" "}
                  и принимаю{" "}
                  <Link target="_blank" className={linkClass} href={ROUTES.OFFER}>
                    оферту
                  </Link>
                </span>
              </label>
              <label className="flex items-start gap-3">
                <input
                  className="mt-0.5 size-5 shrink-0 accent-emerald-700"
                  type="checkbox"
                  checked={marketing}
                  onChange={(e) => setMarketing(e.target.checked)}
                />
                <span>Хочу получать информацию о скидках и акциях при регистрации</span>
              </label>
              <Link target="_blank" className={linkClass + " block text-xs"} href={ROUTES.PRIVACY}>
                Политика конфиденциальности
              </Link>
            </div>
          )}
          {(step === "start" || step === "bind") && (
            <nav className="flex flex-wrap justify-between gap-3 border-t border-slate-100 pt-4 text-sm">
              {mode !== "login" && (
                <Link className={linkClass} href={ROUTES.LOGIN + next}>
                  Войти
                </Link>
              )}
              {mode === "login" && (
                <Link className={linkClass} href={ROUTES.REGISTER + next}>
                  Регистрация
                </Link>
              )}
              {mode !== "recovery" && (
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
