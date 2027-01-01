import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { handlePhoneInputChange } from "@/shared/lib/format/phone";

export const inputClass =
  "mt-1 block min-h-13 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-base font-normal text-slate-950 outline-none transition focus:border-emerald-600 focus:bg-white focus:ring-2 focus:ring-emerald-100";
export const buttonClass =
  "flex min-h-13 w-full items-center justify-center rounded-xl bg-emerald-700 px-4 py-3 text-base font-bold text-white transition hover:bg-emerald-800 disabled:opacity-50";
export const linkClass = "font-semibold text-emerald-800 hover:underline";

export function Phone({ value, change, error }: { value: string; change: (value: string) => void; error?: string | undefined }) {
  return (
    <label className="block text-sm font-medium">
      Номер телефона
      <input
        type="tel"
        aria-invalid={!!error}
        autoComplete="tel"
        className={inputClass}
        placeholder="+7 (000) 000-00-00"
        value={value}
        onChange={(e) => change(handlePhoneInputChange(e.target.value, value))}
        required
      />
      {error && <span role="alert" className="mt-1 block text-sm text-red-700">{error}</span>}
    </label>
  );
}

export function Password({
  value,
  change,
  error,
  create = false,
}: {
  value: string;
  change: (value: string) => void;
  create?: boolean;
  error?: string | undefined;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <div className="relative" data-feedback-anchor>
        <label className="block text-sm font-medium">
          {create ? "Новый пароль" : "Пароль"}
          <input
            aria-invalid={!!error}
            type={visible ? "text" : "password"}
            className={inputClass + " pr-14"}
            value={value}
            required
            autoComplete={create ? "new-password" : "current-password"}
            onChange={(e) => change(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="absolute right-1 bottom-1 grid size-11 place-items-center text-slate-500"
          aria-label={visible ? "Скрыть пароль" : "Показать пароль"}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={19} /> : <Eye size={19} />}
        </button>
      </div>
      {error && <p role="alert" className="mt-1 text-sm text-red-700">{error}</p>}
      {create && (
        <p className="mt-1 text-xs text-slate-600">
          От 8 символов, заглавная и строчная буквы и цифра.
        </p>
      )}
    </div>
  );
}

export function Code({ value, change, error }: { value: string; change: (value: string) => void; error?: string | undefined }) {
  return (
    <label className="block text-sm font-medium">
      Код подтверждения
      <input
        className={inputClass + " text-center text-xl tracking-[0.35em]"}
        aria-invalid={!!error}
        autoComplete="one-time-code"
        inputMode="numeric"
        required
        pattern="[0-9]{6}"
        data-validate-on-submit
        placeholder="000000"
        value={value}
        onChange={(e) => change(e.target.value.replace(/\D/g, "").slice(0, 6))}
      />
      {error && <span role="alert" className="mt-1 block text-sm text-red-700">{error}</span>}
    </label>
  );
}
