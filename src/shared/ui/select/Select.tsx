"use client";

import { ChevronDown } from "lucide-react";
import { cn } from "@/shared/config";

interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ value: string; label: string }>;
  label: string;
  className?: string;
  errorId?: string;
  disabled?: boolean;
}

export const Select = ({ value, onChange, options, label, className, errorId, disabled }: SelectProps) => (
  <div className={cn("relative min-w-0", className)}>
    <select
      aria-label={label}
      aria-invalid={errorId ? true : undefined}
      aria-describedby={errorId || undefined}
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="min-h-11 w-full aria-invalid:border-rose-400 disabled:opacity-70 appearance-none rounded-xl border border-slate-200 bg-white py-2 pr-10 pl-3 text-sm font-semibold text-slate-700 outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
    <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-slate-500" />
  </div>
);
