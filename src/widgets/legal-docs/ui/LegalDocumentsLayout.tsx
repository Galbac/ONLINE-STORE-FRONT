"use client";

import { createContext, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, FileText, ShieldCheck } from "lucide-react";
import { useDynamicStoreInfo } from "@/entities/settings";
import { cn, ROUTES } from "@/shared/config";
import { safeSessionStorage } from "@/shared/lib/safe-storage";
import { Container } from "@/shared/ui";
import { LEGAL_DOCS_NAV } from "../data/legalDocs";

const legalDocumentReturnPathKey = "grocery-legal-document-return-path";
const legalDocumentPaths = new Set(LEGAL_DOCS_NAV.map((item) => item.href));

export const LegalTocTarget = createContext<HTMLDivElement | null>(null);

export function LegalDocumentsLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const current = LEGAL_DOCS_NAV.find((item) => item.href === pathname);
  const { legalName, inn, ogrn, address, phone, phoneHref, email } = useDynamicStoreInfo();
  const tabsRef = useRef<HTMLDivElement>(null);
  const [tocTarget, setTocTarget] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    const tabs = tabsRef.current;
    if (!tabs) return;
    const revealCurrentTab = () => {
      const active = tabs.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!active || !tabs.clientWidth) return;
      const bounds = tabs.getBoundingClientRect();
      const item = active.getBoundingClientRect();
      if (item.left < bounds.left) tabs.scrollLeft += item.left - bounds.left;
      else if (item.right > bounds.right) tabs.scrollLeft += item.right - bounds.right;
    };
    revealCurrentTab();
    const observer = new ResizeObserver(revealCurrentTab);
    observer.observe(tabs);
    return () => observer.disconnect();
  }, [pathname]);

  return (
    <main
      data-no-mobile-nav
      className="min-h-screen bg-slate-50/50 py-6 [overflow-wrap:anywhere] sm:py-10 print:bg-white print:p-0"
    >
      <Container className="max-w-7xl">
        {/* Breadcrumbs (Hidden on print) */}
        <nav
          aria-label="Навигация по сайту"
          className="mb-6 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500 print:hidden"
        >
          <button
            type="button"
            onClick={() => {
              const returnPath = safeSessionStorage.getItem(legalDocumentReturnPathKey);
              safeSessionStorage.removeItem(legalDocumentReturnPathKey);
              const returnPathname = returnPath?.split(/[?#]/, 1)[0] ?? "";
              const isSafeReturnPath =
                Boolean(returnPath?.startsWith("/")) &&
                !returnPath?.startsWith("//") &&
                !legalDocumentPaths.has(returnPathname);

              router.replace(isSafeReturnPath ? returnPath! : ROUTES.HOME);
            }}
            className="inline-flex items-center gap-1.5 transition hover:text-emerald-700"
          >
            <ArrowLeft size={14} />
            Назад
          </button>
          <span>/</span>
          <span className="text-slate-400">Юридические документы</span>
          <span>/</span>
          <span className="text-slate-800">{current?.title}</span>
        </nav>

        {/* Mobile Document Selector Tabs Carousel (Hidden on print) */}
        <div
          ref={tabsRef}
          data-legal-document-tabs
          className="mb-6 overflow-x-auto pb-2 lg:hidden print:hidden"
        >
          <div className="flex gap-2">
            {LEGAL_DOCS_NAV.map((navItem) => {
              const isActive = navItem.slug === current?.slug;
              return (
                <Link
                  prefetch={false}
                  key={navItem.slug}
                  href={navItem.href}
                  scroll={false}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-all active:scale-95",
                    isActive
                      ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                      : "border-slate-200 bg-white text-slate-700 hover:border-emerald-200 hover:text-emerald-700",
                  )}
                >
                  <span className="max-w-48 whitespace-normal">{navItem.title}</span>
                  {navItem.badge && (
                    <span
                      className={cn(
                        "rounded-md px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider",
                        isActive
                          ? "bg-black/10 text-white"
                          : "bg-slate-100 text-slate-600",
                      )}
                    >
                      {navItem.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        </div>

        {/* Main 2-Column Responsive Grid */}
        <div className="grid gap-8 lg:grid-cols-[290px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)] lg:items-start print:block">
          {/* LEFT COLUMN: Sticky Sidebar Navigation (Desktop) */}
          <aside className="hidden lg:block space-y-6 sticky top-[calc(var(--store-header-height,10rem)+1rem)] print:hidden">
            {/* Document Switcher Card */}
            <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-xs font-black tracking-wider uppercase text-slate-400">
                  Документы магазина
                </h3>
                <span className="flex size-2 rounded-full bg-emerald-500" />
              </div>
              <nav aria-label="Юридические документы" className="space-y-1.5">
                {LEGAL_DOCS_NAV.map((item) => {
                  const isCurrent = item.slug === current?.slug;
                  return (
                    <Link
                      prefetch={false}
                      key={item.slug}
                      href={item.href}
                      scroll={false}
                      aria-current={isCurrent ? "page" : undefined}
                      className={cn(
                        "group flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs font-bold transition-colors",
                        isCurrent
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800 shadow-2xs font-extrabold"
                          : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900",
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText
                          size={15}
                          className={cn(
                            "shrink-0 transition",
                            isCurrent ? "text-emerald-600" : "text-slate-400 group-hover:text-slate-600",
                          )}
                        />
                        <span className="break-words">{item.title}</span>
                      </div>
                      {item.badge && (
                        <span
                          className={cn(
                            "rounded-md px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider shrink-0 ml-1.5",
                            isCurrent
                              ? "bg-emerald-200/70 text-emerald-900"
                              : "bg-slate-100 text-slate-500",
                          )}
                        >
                          {item.badge}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div ref={setTocTarget} className="empty:hidden" />

            {/* Operator Legal Credentials Badge */}
            <div className="rounded-3xl border border-slate-200/80 bg-gradient-to-br from-slate-50/80 to-white p-5 shadow-xs space-y-3 text-xs">
              <div className="flex items-center gap-2 text-slate-900 font-bold">
                <ShieldCheck size={16} className="text-emerald-600" />
                <span>Реквизиты оператора</span>
              </div>
              <div className="space-y-1.5 text-slate-500 text-[11px] leading-relaxed">
                <p className="font-semibold text-slate-800">{legalName}</p>
                <p>ИНН: <span className="font-mono text-slate-700 font-semibold">{inn}</span></p>
                <p>ОГРНИП: <span className="font-mono text-slate-700 font-semibold">{ogrn}</span></p>
                <p className="pt-1 text-slate-600">{address}</p>
              </div>
              {phone || email ? <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                {email ? <a
                  href={`mailto:${email}`}
                  className="text-emerald-700 font-semibold hover:underline"
                >
                  {email}
                </a> : null}
                {phone && email ? <span aria-hidden="true" className="text-slate-300">•</span> : null}
                {phone ? <a
                  href={phoneHref}
                  className="text-slate-700 font-semibold hover:text-emerald-700"
                >
                  {phone}
                </a> : null}
              </div> : null}
            </div>
          </aside>

          <LegalTocTarget.Provider value={tocTarget}>
            {children}
          </LegalTocTarget.Provider>
        </div>
      </Container>
    </main>
  );
}
