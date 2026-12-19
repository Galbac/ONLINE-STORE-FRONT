"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle, KeyRound, Loader2, RefreshCw, Send, ShieldCheck } from "lucide-react";
import { useVisibleRefresh } from "@/shared/lib/hooks";
import { authApi } from "@/entities/auth";
import { formatPhoneMask, normalizePhoneNumber } from "@/shared/lib/format/phone";
import { extractErrorMessage, isApiErrorStatus } from "@/shared/api";
import { cn, ROUTES } from "@/shared/config";
import { storeAuthTokens } from "@/shared/ui";
import type { RegisterDraftData } from "@/features/register-user";

export const VerifyOtpForm = () => {
  const router = useRouter();
  const [draft, setDraft] = useState<RegisterDraftData | null>(null);
  const [otpCode, setOtpCode] = useState<string[]>(["", "", "", ""]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [now, setNow] = useState(Date.now);
  const [rejectedCode, setRejectedCode] = useState("");
  const busy = useRef(false);
  const isCall = draft?.method === "call";
  const remaining = draft?.expiresAt ? Math.max(0, Math.ceil((draft.expiresAt - now) / 1000)) : null;
  const closed = Boolean(draft?.closedReason) || remaining === 0;
  const otpCooldown = Math.max(0, Math.ceil(((draft?.resendAt ?? 0) - now) / 1000));
  const digits = otpCode.join("");
  const [isResending, setIsResending] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = sessionStorage.getItem("grocery_reg_draft");
      if (!saved) {
        router.replace(ROUTES.REGISTER);
        return;
      }
      const parsed: RegisterDraftData = JSON.parse(saved);
      if (!parsed.email || !parsed.name || !parsed.password) {
        router.replace(ROUTES.REGISTER);
        return;
      }
      setDraft(parsed);
      const focus = setTimeout(() => otpInputRefs.current[0]?.focus({ preventScroll: true }), 150);
      return () => clearTimeout(focus);
    } catch {
      router.replace(ROUTES.REGISTER);
    }
  }, [router]);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 1000);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, []);

  const handleOtpChange = (index: number, value: string): void => {
    const clean = value.replace(/\D/g, "");
    const start = clean.length === 4 ? 0 : index;
    const input = clean.length === 4 ? clean : clean.slice(-1);
    setOtpCode((current) => {
      const next = [...current];
      if (!input) next[start] = "";
      for (let i = 0; i < input.length; i++) next[start + i] = input.charAt(i);
      return next;
    });
    setErrorMessage(null);
    setSuccessMessage(null);
    if (input) otpInputRefs.current[Math.min(start + input.length, 3)]?.focus();
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === "Backspace" && !otpCode[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>): void => {
    e.preventDefault();
    const pastedData = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 4);
    if (!pastedData) return;
    if (pastedData.length === 4) handleOtpChange(0, pastedData);
  };

  const handleResend = async (): Promise<void> => {
    if (!draft || otpCooldown > 0 || busy.current) return;
    busy.current = true;
    try {
      setErrorMessage(null);
      setSuccessMessage(null);
      setIsResending(true);
      const res = await authApi.sendRegisterOtp({
        email: draft.email,
        phone: normalizePhoneNumber(draft.phone),
        verification_method: draft.method ?? "email",
      });
      const sentAt = Date.now();
      const updatedDraft = {
        ...draft,
        method: res.verification_method,
        callPhone: res.call_phone,
        challengeId: res.challenge_id,
        closedReason: "",
        expiresAt: sentAt + res.expires_in * 1000, resendAt: sentAt + res.cooldown_seconds * 1000,
      };
      sessionStorage.setItem("grocery_reg_draft", JSON.stringify(updatedDraft));
      setDraft(updatedDraft);
      setNow(sentAt);
      setOtpCode(["", "", "", ""]);
      setRejectedCode("");
      setSuccessMessage(res.message);
      requestAnimationFrame(() => otpInputRefs.current[0]?.focus());
    } catch (error) {
      setErrorMessage(extractErrorMessage(error, "Не удалось запросить подтверждение. Попробуйте позже."));
    } finally {
      busy.current = false;
      setIsResending(false);
    }
  };

  const verify = async (signal?: AbortSignal): Promise<void> => {
    if (!draft || busy.current || closed) return;
    if (!isCall && (digits.length !== 4 || digits === rejectedCode)) return;
    busy.current = true;
    if (!signal) setErrorMessage(null);
    try {
      if (isCall && draft.challengeId) {
        const { confirmed } = await authApi.registerCallStatus({
          challenge_id: draft.challengeId,
          email: draft.email,
          phone: normalizePhoneNumber(draft.phone),
        });
        if (signal?.aborted || !confirmed) {
          busy.current = false;
          return;
        }
      }
      setIsPending(true);
      setErrorMessage(null);
      setSuccessMessage(null);
      const response = await authApi.register({
        email: draft.email,
        name: draft.name,
        phone: normalizePhoneNumber(draft.phone),
        password: draft.password,
        verification_method: draft.method ?? "email",
        challenge_id: draft.challengeId ?? null,
        otp_code: isCall ? "call" : digits,
        agreed_to_privacy: draft.agreement,
        marketing_consent: draft.marketingConsent,
      });
      storeAuthTokens({
        accessToken: response.access_token,
        refreshToken: response.refresh_token,
        remember: true,
      });
      sessionStorage.removeItem("grocery_reg_draft");
      router.replace(ROUTES.PROFILE);
    } catch (error) {
      busy.current = false;
      setIsPending(false);
      if (signal?.aborted || (isCall && isApiErrorStatus(error, 429))) return;
      if (isApiErrorStatus(error, 410)) {
        const updated = { ...draft, closedReason: extractErrorMessage(error, "Запросите подтверждение ещё раз.") };
        setDraft(updated);
        sessionStorage.setItem("grocery_reg_draft", JSON.stringify(updated));
        return;
      }
      if (!isCall && isApiErrorStatus(error, 400)) {
        setRejectedCode(digits);
        requestAnimationFrame(() => otpInputRefs.current[0]?.focus());
      }
      setErrorMessage(extractErrorMessage(error, "Не удалось подтвердить регистрацию. Попробуйте позже."));
    }
  };

  useVisibleRefresh(verify, isCall && Boolean(draft?.challengeId) && !closed && !isResending && !errorMessage, 4_000);

  if (!draft) {
    return (
      <div className="flex h-64 items-center justify-center rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xl shadow-slate-900/5">
        <Loader2 className="size-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  return (
    <form
      className="space-y-6 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xl shadow-slate-900/5 sm:p-10"
      onSubmit={(event) => { event.preventDefault(); void verify(); }}
    >
      <div className="text-center sm:text-left">
        <div className="hidden size-12 items-center justify-center rounded-2xl [@media(min-height:661px)]:inline-flex bg-emerald-50 text-emerald-700 border border-emerald-200/80 mb-3 shadow-2xs">
          <KeyRound size={22} />
        </div>
        <h1 className="text-xl font-bold text-slate-900">
          {draft.method === "sms" || isCall ? "Подтверждение телефона" : "Подтверждение почты"}
        </h1>
        <p className="mt-1 text-xs text-slate-500 leading-relaxed">
          {isCall ? (
            <>Позвоните с номера <strong>{formatPhoneMask(draft.phone)}</strong> по номеру ниже. Вернитесь сюда после звонка. Регистрация завершится автоматически.</>
          ) : (
            <>Введите 4 цифры из {draft.method === "sms" ? "СМС на номер" : "письма на адрес"}{" "}
              <strong className="text-slate-800 font-semibold break-all">
                {draft.method === "sms" ? formatPhoneMask(draft.phone) : draft.email}
              </strong>.
            </>
          )}
        </p>
      </div>

      <div className="rounded-2xl border border-emerald-100 bg-emerald-50/40 p-5">
        {isCall ? (
          <div className="text-center">
            <p className="text-xs font-medium text-slate-600">Номер для звонка</p>
            {!closed && draft.callPhone && (
              <a className="mt-2 inline-block text-xl font-bold text-emerald-800 underline" href={`tel:${draft.callPhone}`}>
                {formatPhoneMask(draft.callPhone)}
              </a>
            )}
          </div>
        ) : (
          <>
            <label className="block text-center text-xs font-bold text-slate-700 mb-3">
              Код подтверждения
            </label>

            <div className="flex min-w-0 items-center justify-center gap-2 py-2 sm:gap-4">
              {[0, 1, 2, 3].map((index) => (
                <input
                  key={index}
                  ref={(el) => {
                    otpInputRefs.current[index] = el;
                  }}
                  type="text"
                  aria-label={`Цифра ${index + 1} кода подтверждения`}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={4}
                  autoComplete={index === 0 ? "one-time-code" : "off"}
                  disabled={isPending || isResending || closed}
                  aria-invalid={Boolean(digits && rejectedCode === digits)}
                  onFocus={(event) => event.target.select()}
                  value={otpCode[index] || ""}
                  onChange={(e) => handleOtpChange(index, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(index, e)}
                  onPaste={handleOtpPaste}
                  className="size-14 min-w-0 rounded-2xl border-2 border-slate-300 bg-white text-center font-mono text-2xl font-black text-slate-900 shadow-sm transition-all focus:border-emerald-600 focus:outline-none focus:ring-4 focus:ring-emerald-500/20"
                />
              ))}
            </div>
          </>
        )}

        <div className="mt-4 text-center">
          {otpCooldown > 0 ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
              <RefreshCw size={13} />
              <span>Повторный запрос через {otpCooldown} сек</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={handleResend}
              disabled={isResending || isPending}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 hover:text-emerald-700 hover:underline transition-all disabled:opacity-60 cursor-pointer"
            >
              {isResending ? (
                <>
                  <Loader2 size={13} className="animate-spin" />
                  <span>Отправка...</span>
                </>
              ) : (
                <>
                  <Send size={13} />
                  <span>{isCall ? "Запросить номер ещё раз" : "Отправить код ещё раз"}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {draft.closedReason ? (
        <p role="alert" className="text-center text-xs font-semibold text-rose-700">{draft.closedReason}</p>
      ) : remaining !== null && (
        <p className="text-center text-xs text-slate-500 tabular-nums">
          {remaining > 0 ? (
            <>{isCall ? "Время для звонка" : "Код действует ещё"} {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}</>
          ) : isCall ? "Время ожидания истекло. Запросите номер ещё раз." : "Срок действия кода истёк. Запросите новый код."}
        </p>
      )}

      {errorMessage || (!closed && digits && digits === rejectedCode) ? (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-semibold text-rose-700 animate-in fade-in-0 duration-150">
          {errorMessage || "Этот код уже отклонён. Проверьте цифры или запросите новый код."}
        </div>
      ) : null}

      {!closed && successMessage ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-semibold text-emerald-700 flex items-center gap-2 animate-in fade-in-0 duration-150">
          <CheckCircle size={15} className="shrink-0" />
          <span>{successMessage}</span>
        </div>
      ) : null}

      <div className="space-y-3 pt-1">
        <button
          type="submit"
          disabled={isPending || isResending || closed || (!isCall && (digits.length !== 4 || digits === rejectedCode))}
          className={cn(
            "flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 text-xs font-extrabold uppercase tracking-wider text-white shadow-lg shadow-emerald-600/20 hover:from-emerald-700 hover:to-teal-800 hover:shadow-emerald-600/30 active:scale-[0.99] transition-all disabled:opacity-60 cursor-pointer",
            isPending && "cursor-wait opacity-75",
          )}
        >
          {isPending ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              <span>Проверяем…</span>
            </>
          ) : (
            <>
              <span>{isCall ? "Проверить звонок" : "Подтвердить и завершить"}</span>
              <ShieldCheck size={16} />
            </>
          )}
        </button>

        <div className="text-center pt-2">
          <Link
            href={ROUTES.REGISTER}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-emerald-700 transition"
          >
            <ArrowLeft size={14} />
            <span>Изменить данные или способ подтверждения</span>
          </Link>
        </div>
      </div>
    </form>
  );
};
