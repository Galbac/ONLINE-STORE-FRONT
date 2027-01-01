"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Check, MailOpen } from "lucide-react";
import { authApi } from "@/entities/auth";
import { userApi, type UserMeResponse, type UserMeUpdateRequest } from "@/entities/user";
import { extractErrorMessage } from "@/shared/api";
import { useModalFocus } from "@/shared/lib/useModalFocus";
import { linkClass } from "./Controls";

type EmailUpdate = UserMeUpdateRequest & { email: string };
type Pending = { id: string; email: string; resendAt: number; expiresAt: number };

async function requestCode(email: string): Promise<Pending> {
  const response = await authApi.startProfileEmail(email);
  const now = Date.now();
  return {
    id: response.challenge_id, email,
    resendAt: now + (response.resend_after_seconds ?? 60) * 1000,
    expiresAt: now + response.expires_in * 1000,
  };
}

export function useProfileEmail(onVerified: (user: UserMeResponse) => void, edit: () => void) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [update, setUpdate] = useState<EmailUpdate | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  async function start(values: EmailUpdate) {
    setError("");
    setSending(true);
    try {
      if (!pending || pending.email !== values.email || pending.expiresAt <= Date.now()) {
        setPending(await requestCode(values.email));
      }
      setUpdate(values);
    } finally {
      setSending(false);
    }
  }

  return {
    start,
    button: (email: string) => (
      <div className="text-sm">
        <button type="button" disabled={sending} className={linkClass}
          onClick={() => start({ email }).catch(e => setError(extractErrorMessage(e, "Не удалось отправить код")))}>
          {sending ? "Отправляем…" : "Подтвердить почту"}
        </button>
        {error && <p role="alert" className="text-red-700">{error}</p>}
      </div>
    ),
    dialog: pending && update && (
      <VerifyEmail pending={pending} update={update} onResend={setPending}
        back={() => setUpdate(null)} edit={() => { setUpdate(null); edit(); }}
        done={user => { setUpdate(null); setPending(null); onVerified(user); }} />
    ),
  };
}

function VerifyEmail({ pending, update, onResend, back, edit, done }: {
  pending: Pending;
  update: EmailUpdate;
  onResend: (next: Pending) => void;
  back: () => void;
  edit: () => void;
  done: (user: UserMeResponse) => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now);
  const seconds = Math.max(0, Math.ceil((pending.resendAt - now) / 1000));
  const dialog = useModalFocus<HTMLDivElement>(true, back, !busy);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    const timer = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= pending.resendAt) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pending]);

  async function submit(resend = false) {
    if (busy || (resend ? seconds > 0 : code.length !== 6)) return;
    setError("");
    setBusy(true);
    try {
      if (resend) {
        onResend(await requestCode(update.email));
        setCode("");
        setNow(Date.now());
      } else {
        done(await userApi.updateMe({ ...update, email_confirmation: { challenge_id: pending.id, code } }));
      }
    } catch (e) {
      setError(extractErrorMessage(e, "Не удалось подтвердить почту"));
      input.current?.select();
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[65] grid place-items-center bg-black/40 backdrop-blur-xs sm:p-4">
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="verify-title"
        className="h-dvh max-h-full w-full max-w-md overflow-y-auto bg-white text-center text-slate-950 shadow-xl sm:h-auto sm:rounded-3xl">
        <header className="relative flex min-h-20 items-center justify-center bg-gradient-to-r from-emerald-950 to-emerald-700 px-12 font-bold text-white">
          <button type="button" aria-label="Назад" disabled={busy} onClick={back} className="absolute left-2 grid size-11 place-items-center"><ArrowLeft size={21} /></button>
          Электронная почта
        </header>
        <form className="relative -mt-3 rounded-t-3xl bg-white px-5 pt-9 pb-6 sm:px-8" onSubmit={e => { e.preventDefault(); void submit(); }}>
          <div className="relative mx-auto grid size-24 place-items-center rounded-full bg-emerald-50 text-emerald-700">
            <MailOpen size={44} strokeWidth={1.6} />
            <span className="absolute right-0 bottom-0 grid size-8 place-items-center rounded-full border-2 border-white bg-emerald-700 text-white"><Check size={17} /></span>
          </div>
          <h2 className="mt-6 text-2xl font-extrabold" id="verify-title">Проверьте почту</h2>
          <p className="mt-2 text-sm text-slate-600">Отправили код из 6 цифр на</p>
          <p className="mt-1 font-bold break-all">{update.email}</p>
          <label className="relative mt-6 grid grid-cols-6 gap-2">
            <input ref={input} aria-label="Код из письма" aria-invalid={!!error} autoComplete="one-time-code"
              inputMode="numeric" readOnly={busy} value={code} data-validate-on-submit
              onChange={event => { setCode(event.target.value.replace(/\D/g, "").slice(0, 6)); setError(""); }}
              className="peer absolute inset-0 size-full cursor-text opacity-0" />
            {Array.from({ length: 6 }, (_, i) => (
              <span key={i} aria-hidden="true" className={`grid h-14 place-items-center border-b-2 text-3xl font-bold ${error ? "border-red-600" : i <= code.length ? "border-emerald-700" : "border-slate-200"}`}>
                {code[i] ?? (i === code.length && <span className="h-6 w-0.5 bg-emerald-700" />)}
              </span>
            ))}
          </label>
          {error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
          <button type="submit" disabled={busy || code.length !== 6} className="mt-7 h-13 w-full rounded-2xl bg-emerald-700 font-bold text-white disabled:bg-slate-200 disabled:text-slate-500">Подтвердить</button>
          <button type="button" disabled={busy || seconds > 0} onClick={() => submit(true)} className="mt-2 min-h-11 w-full text-sm font-semibold text-emerald-800 disabled:text-slate-500">
            {seconds > 0 ? `Повторить через ${seconds} с` : "Отправить код ещё раз"}
          </button>
          <button type="button" disabled={busy} onClick={edit} className="min-h-11 w-full text-sm font-semibold text-emerald-800">Изменить адрес</button>
        </form>
      </div>
    </div>,
    document.body,
  );
}
