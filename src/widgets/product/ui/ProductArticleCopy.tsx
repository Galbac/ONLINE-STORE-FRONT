"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/shared/config";

interface ProductArticleCopyProps {
  article: string;
  className?: string;
}

export const ProductArticleCopy = ({ article, className }: ProductArticleCopyProps) => {
  const [copied, setCopied] = useState(false);
  const [isCopying, setIsCopying] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
  }, []);

  const copyToClipboard = async (text: string): Promise<boolean> => {
    if (typeof navigator !== "undefined" && navigator.clipboard && window.isSecureContext) {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        const writePromise = navigator.clipboard.writeText(text);
        const timeoutPromise = new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error("Timeout")), 5000);
        });
        await Promise.race([writePromise, timeoutPromise]);
        return true;
      } catch {
        // Fallback
      } finally {
        if (timeout) clearTimeout(timeout);
      }
    }

    if (typeof document !== "undefined") {
      const textArea = document.createElement("textarea");
      const previousFocus = document.activeElement;
      try {
        textArea.value = text;
        textArea.style.position = "fixed";
        textArea.style.left = "-9999px";
        textArea.style.top = "-9999px";
        textArea.setAttribute("readonly", "");
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        return document.execCommand("copy");
      } catch {
        return false;
      } finally {
        textArea.remove();
        if (previousFocus instanceof HTMLElement) previousFocus.focus();
      }
    }

    return false;
  };

  const handleCopy = async () => {
    if (isCopying) return;
    if (resetTimer.current) clearTimeout(resetTimer.current);
    setIsCopying(true);
    setCopied(false);
    setCopyFailed(false);
    try {
      const success = await copyToClipboard(article);
      setCopied(success);
      setCopyFailed(!success);
      if (success) resetTimer.current = setTimeout(() => setCopied(false), 3000);
    } finally {
      setIsCopying(false);
    }
  };

  return (
    <div className="relative inline-flex max-w-full flex-wrap items-center gap-2.5">
      <button
        type="button"
        onClick={handleCopy}
        disabled={isCopying}
        aria-busy={isCopying}
        className={cn(
          "group inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold tracking-wide transition-all select-none shadow-2xs cursor-pointer disabled:cursor-wait disabled:opacity-70",
          copied
            ? "bg-emerald-50 text-emerald-800 border border-emerald-300 ring-2 ring-emerald-500/20"
            : "bg-slate-100/90 text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300 active:scale-95 border border-slate-200/90",
          className,
        )}
        title="Нажмите, чтобы скопировать артикул"
        aria-label={"Скопировать артикул " + article}
      >
        <span>Арт. {article}</span>
        {copied ? (
          <Check size={14} className="text-emerald-600 animate-in zoom-in-75 duration-150 stroke-[2.5]" />
        ) : (
          <Copy size={14} className="text-slate-400 group-hover:text-emerald-600 transition-colors" />
        )}
      </button>

      {isCopying ? <span role="status" className="text-xs text-slate-500">Копирование…</span> : null}

      {copyFailed ? (
        <div className="basis-full space-y-1.5">
          <p role="alert" className="text-xs text-rose-700">Не удалось скопировать. Скопируйте артикул вручную.</p>
          <input
            aria-label="Артикул для ручного копирования"
            className="max-w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
            readOnly
            value={article}
            onFocus={(event) => event.currentTarget.select()}
          />
        </div>
      ) : null}

      {/* Плашка о том что скопировано */}
      {copied ? (
        <span role="status" className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white shadow-xs animate-in fade-in-0 zoom-in-95 duration-200">
          <Check size={12} className="stroke-[3]" />
          Скопировано!
        </span>
      ) : null}
    </div>
  );
};
