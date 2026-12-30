"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";

interface AdminSectionProps {
  id?: string;
  title: string;
  children: ReactNode;
  icon?: LucideIcon;
  initiallyOpen?: boolean;
  className?: string;
}

// Closed sections stay in the form so the existing payload and dirty tracking stay intact.
export function AdminSection({ id, children, title, icon: Icon, initiallyOpen = false, className = "" }: AdminSectionProps) {
  const section = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const element = section.current;
    if (!element) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const expandDesktop = () => {
      if (desktop.matches) element.open = true;
    };
    expandDesktop();
    desktop.addEventListener("change", expandDesktop);
    return () => desktop.removeEventListener("change", expandDesktop);
  }, []);

  return (
    <details id={id} ref={section} open={initiallyOpen} className={`shift-section ${className}`}
      onInvalidCapture={event => { event.currentTarget.open = true; }}>
      <summary className="lg:hidden">
        {Icon && <Icon size={21} className="text-accent-primary" />}
        {title}
        <ChevronDown size={18} className="ml-auto shrink-0 text-text-muted" />
      </summary>
      {!Icon && <h2 className="mb-5 hidden text-xl font-bold lg:block">{title}</h2>}
      <div className={Icon ? "lg:contents" : "space-y-4"}>{children}</div>
    </details>
  );
}
