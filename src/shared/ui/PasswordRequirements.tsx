import { CheckCircle2, Circle } from "lucide-react";
import { getPasswordRules } from "@/shared/lib/password";

interface PasswordRequirementsProps {
  id: string;
  password: string;
}

export const PasswordRequirements = ({ id, password }: PasswordRequirementsProps) => (
  <ul id={id} aria-label="Требования к паролю" aria-live="polite"
    className="grid gap-1.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs font-medium">
    {getPasswordRules(password).map(({ title, isValid, progress }) => (
      <li key={title} className="flex items-center gap-2">
        {isValid ? (
          <CheckCircle2 size={15} className="shrink-0 text-emerald-600" aria-hidden />
        ) : (
          <Circle size={15} className="shrink-0 text-slate-400" aria-hidden />
        )}
        <span className="sr-only">{isValid ? "Выполнено. " : "Требуется. "}</span>
        <span className={isValid ? "text-emerald-800" : "text-slate-600"}>{title}{progress}</span>
      </li>
    ))}
  </ul>
);
