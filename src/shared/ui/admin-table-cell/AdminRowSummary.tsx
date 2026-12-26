"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";

type Props = {
  title: string;
  href?: string;
  children: ReactNode;
};

export function AdminRowSummary({ title, href, children }: Props) {
  const [open, setOpen] = useState(false);
  const content = (
    <span className="flex min-w-0 flex-1 flex-col gap-1 py-1 text-left [overflow-wrap:anywhere]">
      <strong className="text-base text-text-primary">{title}</strong>
      <span className="text-sm text-text-secondary">{children}</span>
    </span>
  );

  return (
    <td className="shift-summary" data-open={open}>
      {href && <Link prefetch={false} className="min-w-0 flex-1" href={href}>{content}</Link>}
      <button type="button" aria-expanded={open}
        aria-label={href ? `Подробности и действия для «${title}»` : undefined}
        onClick={() => setOpen(value => !value)}
        className={`flex min-h-11 min-w-11 items-center justify-center gap-2 text-accent-primary ${href ? "" : "w-full"}`}>
        {!href && content}
        <ChevronDown size={20} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
    </td>
  );
}
