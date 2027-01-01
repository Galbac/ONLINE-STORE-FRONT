import { useState } from "react";
import { Check, Copy, Eye, EyeOff, PhoneCall } from "lucide-react";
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

export function CallDestination({ number }: { number: string }) {
  const [copied, setCopied] = useState<boolean>();
  const label = number.replace(/^\+?7(\d{3})(\d{3})(\d{2})(\d{2})$/, "+7 $1 $2-$3-$4");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(number);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 p-3">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-slate-600">Номер для звонка</p>
          <p className="mt-1 text-base font-bold tabular-nums select-all sm:text-lg">{label}</p>
        </div>
        <button
          type="button"
          aria-label="Скопировать номер"
          onClick={copy}
          className="grid size-11 shrink-0 place-items-center rounded-full text-slate-600 hover:bg-slate-100"
        >
          {copied ? <Check size={18} className="text-emerald-700" /> : <Copy size={18} />}
        </button>
        <a
          aria-label={"Позвонить на " + label}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
          href={"tel:" + number}
        >
          <PhoneCall size={19} />
        </a>
      </div>
      {copied !== undefined && (
        <p role="status" className="mt-2 text-sm text-slate-600">
          {copied ? "Номер скопирован" : "Выделите номер и скопируйте его вручную."}
        </p>
      )}
    </div>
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
