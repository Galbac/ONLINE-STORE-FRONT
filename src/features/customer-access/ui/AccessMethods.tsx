import { useState } from "react";
import {
  AtSign,
  ChevronDown,
  ChevronRight,
  KeyRound,
  Mail,
  MessageSquareText,
  Phone,
  X,
} from "lucide-react";
import { loginLabels, type LoginMethod } from "@/shared/config";
import { useModalFocus } from "@/shared/lib/useModalFocus";

const icons = {
  phone_password: KeyRound,
  email_password: AtSign,
  email: Mail,
  sms: MessageSquareText,
  call: Phone,
};

interface Props {
  title: string;
  direct: boolean;
  methods: LoginMethod[];
  disabled: boolean;
  onSelect: (method: LoginMethod) => void;
}

export function AccessMethods(props: Props) {
  if (!props.direct) return <MethodDialog {...props} />;
  const method = props.methods[0];
  if (!method) return null;
  const Icon = icons[method];
  return (
    <button
      type="button"
      className="flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-base font-bold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50"
      disabled={props.disabled}
      onClick={() => props.onSelect(method)}
    >
      <Icon size={18} aria-hidden />
      {loginLabels[method]}
    </button>
  );
}

function MethodDialog({ title, methods, disabled, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const ref = useModalFocus<HTMLDivElement>(open, close);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex min-h-11 w-full items-center justify-center gap-1 text-sm font-semibold text-slate-800 hover:text-emerald-800"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {title}
        <ChevronDown size={18} aria-hidden />
      </button>
      {open && (
        <div
          className="fixed inset-0 z-[90] flex items-end justify-center bg-slate-950/40 sm:items-center sm:p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget) close();
          }}
        >
          <div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white px-5 pt-4 pb-[max(1.25rem,var(--sab))] shadow-xl sm:rounded-3xl"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-xl font-bold tracking-tight">{title}</h2>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={close}
                className="grid size-11 shrink-0 place-items-center rounded-full text-slate-600 hover:bg-slate-100"
              >
                <X size={20} aria-hidden />
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {methods.map((method) => {
                const Icon = icons[method];
                return (
                  <button
                    key={method}
                    type="button"
                    disabled={disabled}
                    className="flex min-h-16 w-full items-center gap-3 py-3 text-left font-semibold hover:text-emerald-800"
                    onClick={() => {
                      close();
                      onSelect(method);
                    }}
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-800">
                      <Icon size={20} aria-hidden />
                    </span>
                    {loginLabels[method]}
                    <ChevronRight className="ml-auto text-slate-500" size={18} aria-hidden />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
