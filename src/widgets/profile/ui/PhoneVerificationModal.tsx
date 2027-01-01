"use client";

import { createPortal } from "react-dom";
import { useVisibleRefresh } from "@/shared/lib/hooks";
import { useModalFocus } from "@/shared/lib/useModalFocus";
import type { RefObject } from "react";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { AlertCircle, Loader2, ShieldCheck, X } from "lucide-react";
import { userApi, type UserMeResponse } from "@/entities/user";
import { useDynamicStoreInfo } from "@/entities/settings";
import { extractErrorMessage, isApiErrorStatus } from "@/shared/api";
import { profilePhone } from "../model/profileEdit";

interface PhoneVerificationModalProps {
  returnFocusRef?: RefObject<HTMLElement | null>;
  isOpen: boolean;
  phone: string;
  onClose: () => void;
  onSuccess: (user: UserMeResponse) => void;
}

export const PhoneVerificationModal = ({
  isOpen,
  phone,
  onClose,
  onSuccess,
  returnFocusRef,
}: PhoneVerificationModalProps) => {
  const { settings } = useDynamicStoreInfo();
  const [challenge, setChallenge] = useState<Awaited<ReturnType<typeof userApi.sendPhoneOtp>> | null>(null);
  const isCall = (challenge?.verification_method ?? settings?.phone_verification_method) === "call";
  const callPhone = challenge?.call_phone;
  const [code, setCode] = useState("");
  const [countdown, setCountdown] = useState(0);
  const retryAt = useRef(0);
  const callExpiresAt = useRef(0);
  const verifying = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [isSending, startSending] = useTransition();
  const [isVerifying, setIsVerifying] = useState(false);
  const dialogRef = useModalFocus<HTMLDivElement>(isOpen, onClose, !isVerifying, returnFocusRef);

  const handleSendOtp = useCallback(() => {
    if (verifying.current || retryAt.current > Date.now()) return;
    retryAt.current = Date.now() + 60_000;
    setError(null);
    startSending(async () => {
      try {
        const next = await userApi.sendPhoneOtp();
        callExpiresAt.current = next.call_phone ? Date.now() + 300_000 : 0;
        setChallenge(next);
        setCode("");
        retryAt.current = Date.now() + 60_000;
        setCountdown(60);
      } catch (err: unknown) {
        retryAt.current = 0;
        setError(extractErrorMessage(err, "Не удалось начать подтверждение. Повторите попытку позже."));
      }
    });
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setCode("");
      setError(null);
      return;
    }
    if (callExpiresAt.current <= Date.now()) handleSendOtp();
  }, [isOpen, handleSendOtp]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => {
      setCountdown(Math.max(0, Math.ceil((retryAt.current - Date.now()) / 1000)));
    }, 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  const clearChallenge = () => {
    retryAt.current = 0;
    callExpiresAt.current = 0;
    setCountdown(0);
    setChallenge(null);
  };

  const verify = async (automatic = false) => {
    if (!challenge || isSending || verifying.current) return;
    if (isCall && Date.now() >= callExpiresAt.current) {
      clearChallenge();
      setError("Время ожидания звонка истекло. Запросите номер ещё раз.");
      return;
    }
    if (!isCall && code.length !== 4) {
      setError("Введите 4 цифры из СМС");
      return;
    }
    verifying.current = true;
    if (!automatic) setIsVerifying(true);
    try {
      const result = await userApi.verifyPhoneOtp(isCall ? "call" : code);
      setError(null);
      if ("pending" in result) return;
      clearChallenge();
      onSuccess(result);
      onClose();
    } catch (err) {
      if (isCall && isApiErrorStatus(err, 429)) return;
      if (isApiErrorStatus(err, 409) || isApiErrorStatus(err, 410)) clearChallenge();
      setError(extractErrorMessage(err, isCall ? "Не удалось проверить звонок." : "Неверный или истёкший код."));
    } finally {
      verifying.current = false;
      if (!automatic) setIsVerifying(false);
    }
  };

  useVisibleRefresh(() => verify(true), isOpen && Boolean(callPhone) && !isSending, 4_000);

  if (!isOpen) return null;

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-in fade-in-0 duration-150">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="phone-verification-title" className="relative max-h-[calc(100dvh-32px)] overflow-y-auto w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 sm:p-7 shadow-2xl animate-in zoom-in-95 duration-150">
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть подтверждение телефона"
          disabled={isVerifying}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1.5 rounded-full hover:bg-slate-100 transition"
        >
          <X size={18} />
        </button>

        <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
          <ShieldCheck size={26} />
        </div>

        <h3 id="phone-verification-title" className="text-lg font-bold text-slate-900">
          {isCall ? "Подтверждение звонком" : challenge ? "Подтверждение по СМС" : "Подтверждение номера телефона"}
        </h3>
        <p className="mt-1 text-sm text-slate-600 leading-relaxed" role="status">
          {isSending ? "Запрашиваем подтверждение для номера" : !challenge ? "Ваш номер" : isCall ? "Позвоните с номера" : "Введите код из СМС, отправленной на номер"}{" "}
          <span className="font-bold text-slate-800">{profilePhone(phone)}</span>.
        </p>

        <form onSubmit={(event) => { event.preventDefault(); void verify(); }} className="mt-5 space-y-4">
          {callPhone ? (
            <div className="space-y-3">
              <a className="block rounded-xl bg-emerald-50 p-4 text-center font-bold text-emerald-800" href={`tel:${callPhone}`}>
                Позвонить на {profilePhone(callPhone)}
              </a>
              <p className="text-xs text-slate-600">После звонка вернитесь сюда. Проверим звонок автоматически.</p>
            </div>
          ) : challenge ? <div>
            <label htmlFor="phone-verification-code" className="block text-xs font-bold text-slate-700 mb-1.5">
              Код из СМС
            </label>
            <input
              type="text"
              inputMode="numeric"
              id="phone-verification-code"
              aria-invalid={!!error}
              aria-describedby={error ? "verification-code-error" : undefined}
              autoComplete="one-time-code"
              maxLength={4}
              required
              placeholder="Например, 1234"
              value={code}
              onChange={(e) => { setError(null); setCode(e.target.value.replace(/\D/g, "")); }}
              className="h-12 w-full text-center text-xl font-black tracking-widest rounded-xl border border-slate-300 px-4 text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
            />
          </div> : null}

        {error ? (
          <div id="verification-code-error" role="alert" className="mt-4 flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200/80 p-3 text-xs font-semibold text-rose-800">
            <AlertCircle size={16} className="shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        ) : null}

          <div className="flex items-center justify-between text-xs pt-1">
            {countdown > 0 ? (
              <span className="text-slate-600">Повторный запрос через {countdown} сек.</span>
            ) : (
              <button
                type="button"
                disabled={isSending || isVerifying}
                onClick={handleSendOtp}
                className="font-bold text-emerald-600 hover:text-emerald-700 underline cursor-pointer"
              >
                {isSending ? "Запрашиваем…" : challenge ? (isCall ? "Получить новый номер" : "Отправить код ещё раз") : "Повторить запрос"}
              </button>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isVerifying}
              className="h-11 rounded-xl px-4 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              Отмена
            </button>
            {challenge && <button
              type="submit"
              disabled={isVerifying || isSending || (!isCall && code.length < 4)}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 text-xs font-bold text-white shadow-sm shadow-emerald-700/20 hover:bg-emerald-700 active:scale-95 disabled:opacity-50 transition cursor-pointer"
            >
              {isVerifying ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Проверка...</span>
                </>
              ) : (
                <span>{isCall ? "Проверить звонок" : "Подтвердить"}</span>
              )}
            </button>}
          </div>
        </form>
      </div>
    </div>
  , document.body);
};
