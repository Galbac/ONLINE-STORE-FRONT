"use client";

import { useContext, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Building2,
  Calendar,
  Check,
  ChevronDown,
  FileCheck2,
  Link as LinkIcon,
  Mail,
  Phone,
} from "lucide-react";
import { cn } from "@/shared/config";
import { useDynamicStoreInfo } from "@/entities/settings";
import { handleLegalTableKeyDown, wrapLegalTablesForDisplay } from "@/shared/lib/legal-html";
import type { LegalDocumentConfig } from "../types";
import { LegalTocTarget } from "./LegalDocumentsLayout";

interface LegalDocLayoutProps {
  document: LegalDocumentConfig;
  contentHtml?: string | null | undefined;
}

export function LegalDocLayout({ document, contentHtml }: LegalDocLayoutProps) {
  const tocTarget = useContext(LegalTocTarget);
  const { name, legalName, inn, ogrn, address, phone, phoneHref, email } = useDynamicStoreInfo();
  const [activeSectionId, setActiveSectionId] = useState<string>(
    document.sections[0]?.id || "",
  );
  const [copiedSectionId, setCopiedSectionId] = useState<string | null>(null);
  const [isMobileTocOpen, setIsMobileTocOpen] = useState(false);

  // Parse headings from HTML if contentHtml is provided
  const { processedHtml, htmlToc } = useMemo(() => {
    if (!contentHtml) return { processedHtml: null, htmlToc: [] };
    const toc: { id: string; title: string }[] = [];
    const htmlEntities: Record<string, string> = {
      "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&nbsp;": " ",
    };
    let counter = 0;
    const processed = contentHtml.replace(/<h2([^>]*)>([\s\S]*?)<\/h2>/gi, (_match, attrs, innerText) => {
      counter += 1;
      const clean = innerText.replace(/<[^>]*>/g, "")
        .replace(/&(amp|lt|gt|quot|apos|nbsp);/gi, (entity: string) => htmlEntities[entity.toLowerCase()] ?? entity)
        .replace(/\s+/g, " ").trim();
      const id = `doc-sec-${counter}`;
      toc.push({ id, title: clean });
      return `<h2 id="${id}" class="scroll-mt-[calc(var(--store-header-height,10rem)+1rem)] font-bold text-base sm:text-lg text-slate-900 mt-8 mb-3" ${attrs}>${innerText}</h2>`;
    });
    return { processedHtml: wrapLegalTablesForDisplay(processed), htmlToc: toc };
  }, [contentHtml]);

  // Combined active TOC items
  const activeTocItems = useMemo(() => {
    if (contentHtml && htmlToc.length > 0) {
      return htmlToc.map((item, idx) => ({
        id: item.id,
        title: item.title,
        shortTitle: item.title,
        order: idx + 1,
      }));
    }
    return document.sections.map((s) => ({
      id: s.id,
      title: s.title,
      shortTitle: s.shortTitle || s.title,
      order: s.order,
    }));
  }, [contentHtml, htmlToc, document.sections]);

  // Setup IntersectionObserver for Table of Contents spy
  useEffect(() => {
    if (activeTocItems.length === 0) return;

    const observerCallback: IntersectionObserverCallback = (entries) => {
      const visible = entries.find((e) => e.isIntersecting);
      if (visible) {
        setActiveSectionId(visible.target.id);
      }
    };

    const observer = new IntersectionObserver(observerCallback, {
      root: null,
      rootMargin: "-90px 0px -70% 0px",
      threshold: 0,
    });

    activeTocItems.forEach((item) => {
      const el = window.document.getElementById(item.id);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [activeTocItems]);

  // Copy direct anchor link to clipboard
  const handleCopyAnchor = (sectionId: string) => {
    const url = `${window.location.origin}${document.href}#${sectionId}`;
    navigator.clipboard.writeText(url);
    setCopiedSectionId(sectionId);
    setTimeout(() => setCopiedSectionId(null), 2000);
  };

  return (
    <div className="min-w-0 space-y-6">
      {tocTarget && activeTocItems.length > 0 && createPortal(
        <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <h3 className="mb-3 text-xs font-black tracking-wider uppercase text-slate-400 flex items-center justify-between">
            <span>Содержание документа</span>
            <span className="text-[10px] font-bold text-slate-400 font-mono">
              {activeTocItems.length} пунктов
            </span>
          </h3>
          <nav aria-label="Оглавление документа" className="space-y-1 text-xs">
            {activeTocItems.map((item) => {
              const isActive = activeSectionId === item.id;
              return (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  className={cn(
                    "flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition-all leading-snug",
                    isActive
                      ? "bg-slate-100/90 text-emerald-700 font-bold"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium",
                  )}
                >
                  <span
                    className={cn(
                      "mt-1 size-1.5 rounded-full shrink-0 transition-all",
                      isActive ? "bg-emerald-600 scale-125" : "bg-slate-300",
                    )}
                  />
                  <span className="line-clamp-2">{item.shortTitle || item.title}</span>
                </a>
              );
            })}
          </nav>
        </div>,
        tocTarget,
      )}

      {/* Official Print Header (Only visible in print output) */}
      <div className="hidden print:block mb-6 border-b-2 border-slate-900 pb-4">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-xl font-black text-black">{document.title}</h1>
            <p className="text-xs text-gray-700 mt-1">
              Официальный документ сервиса доставки «{name}»
            </p>
          </div>
          <div className="text-right text-xs text-gray-600 font-mono">
            <p>{legalName}</p>
            <p>ИНН {inn} • ОГРНИП {ogrn}</p>
          </div>
        </div>
        <div className="mt-3 text-[11px] text-gray-500">
          Редакция от {document.effectiveDate} • Сайт: eda-pobeda.ru{phone ? ` • Служба заботы: ${phone}` : ""}
        </div>
      </div>

      {/* Service Action Toolbar (Screen only) */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-sm print:hidden">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          {/* Revision Date Indicator */}
          {document.effectiveDate && <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="flex size-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <Calendar size={14} />
            </span>
            <span>
              Редакция от{" "}
              <time dateTime={document.revisionIsoDate} className="font-bold text-slate-800">
                {document.effectiveDate}
              </time>
            </span>
          </div>}

        </div>

        {/* Mobile Collapsible TOC Trigger Button */}
        {activeTocItems.length > 0 && (
          <div className="mt-3.5 pt-3 border-t border-slate-100 lg:hidden">
            <button
              type="button"
              onClick={() => setIsMobileTocOpen(!isMobileTocOpen)}
              aria-expanded={isMobileTocOpen}
              aria-controls={`legal-mobile-toc-${document.slug}`}
              className="flex w-full items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700"
            >
              <span className="flex items-center gap-1.5">
                <FileCheck2 size={14} className="text-emerald-600" />
                Оглавление документа ({activeTocItems.length} разделов)
              </span>
              <ChevronDown
                size={15}
                className={cn("transition-transform", isMobileTocOpen && "rotate-180")}
              />
            </button>

            {isMobileTocOpen && (
              <nav
                id={`legal-mobile-toc-${document.slug}`}
                aria-label="Мобильное оглавление"
                className="mt-2 space-y-1 rounded-xl border border-slate-200/80 bg-white p-2 text-xs animate-in fade-in-0 duration-150"
              >
                {activeTocItems.map((sec) => (
                  <a
                    key={sec.id}
                    href={`#${sec.id}`}
                    className="block rounded-lg px-2.5 py-1.5 text-slate-600 hover:bg-emerald-50 hover:text-emerald-800"
                  >
                    {sec.title}
                  </a>
                ))}
              </nav>
            )}
          </div>
        )}
      </div>

      {/* Main Document Typography Paper */}
      <article className="rounded-3xl border border-slate-200/80 bg-white p-4 min-[380px]:p-6 sm:p-10 shadow-sm print:border-none print:shadow-none print:p-0">
        {/* Document Header */}
        <header className="border-b border-slate-100 pb-6 print:border-b-0 print:pb-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-black text-emerald-800 uppercase tracking-wider print:hidden">
              {document.badge || "152-ФЗ"}
            </span>
            <span className="text-xs font-bold text-slate-400 print:hidden">
              Магазин «{name}»
            </span>
          </div>
          <h1 className="mt-2.5 text-xl min-[380px]:text-2xl sm:text-3xl font-black text-slate-900 tracking-tight print:hidden">
            {document.title}
          </h1>
          <p className="mt-3 text-xs sm:text-sm text-slate-500 leading-relaxed max-w-3xl">
            {document.description}
          </p>
        </header>

        {/* Document Body */}
        <div className="pt-6">
          {processedHtml ? (
            <div
              className="rich-text-content max-w-none text-sm leading-relaxed text-slate-700 divide-y divide-slate-100 [&>p]:leading-relaxed [&>p]:text-slate-700 [&>h2]:pt-6 [&>h2:first-child]:pt-0"
              onKeyDown={handleLegalTableKeyDown}
              dangerouslySetInnerHTML={{ __html: processedHtml }}
            />
          ) : document.sections.length > 0 ? (
            <div className="space-y-8 divide-y divide-slate-100">
              {document.sections.map((section, idx) => (
                <section
                  key={section.id}
                  id={section.id}
                  className={cn(
                    "scroll-mt-[calc(var(--store-header-height,10rem)+1rem)] print:scroll-mt-0 print:break-inside-avoid",
                    idx > 0 && "pt-8",
                  )}
                >
                  <div className="group flex items-center justify-between gap-3">
                    <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                      {section.title}
                    </h2>
                    <button
                      type="button"
                      onClick={() => handleCopyAnchor(section.id)}
                      className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-slate-400 opacity-0 transition group-hover:opacity-100 hover:bg-slate-100 hover:text-emerald-700 active:scale-95 cursor-pointer print:hidden"
                      title="Скопировать ссылку на пункт"
                      aria-label={`Скопировать прямую ссылку на раздел ${section.title}`}
                    >
                      {copiedSectionId === section.id ? (
                        <Check size={14} className="text-emerald-600" />
                      ) : (
                        <LinkIcon size={14} />
                      )}
                    </button>
                  </div>

                  <div className="mt-3.5 space-y-2.5 text-xs sm:text-sm leading-relaxed text-slate-700 max-w-3xl">
                    {section.paragraphs.map((p, pIdx) => (
                      <p key={pIdx} className="leading-relaxed">
                        {p}
                      </p>
                    ))}
                  </div>

                  {section.subsections && (
                    <div className="mt-4 space-y-4 pl-3 border-l-2 border-slate-100">
                      {section.subsections.map((sub) => (
                        <div key={sub.id} id={sub.id} className="scroll-mt-[calc(var(--store-header-height,10rem)+1rem)]">
                          <h3 className="text-xs sm:text-sm font-bold text-slate-800">
                            {sub.title}
                          </h3>
                          <div className="mt-2 space-y-2 text-xs sm:text-sm text-slate-600">
                            {sub.paragraphs.map((subP, subPIdx) => (
                              <p key={subPIdx}>{subP}</p>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center">
              <p className="text-xs text-slate-500">Текст документа пока недоступен.</p>
            </div>
          )}
        </div>

        {/* Operator Credentials Footer Card inside Article */}
        <footer className="mt-12 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-5 text-xs text-slate-600 print:break-inside-avoid print:bg-white print:border print:p-4">
          <h3 className="font-bold text-slate-900 mb-2 flex items-center gap-1.5">
            <Building2 size={15} className="text-emerald-600" />
            Юридические сведения и оператор сервиса
          </h3>
          <div className="grid gap-2 sm:grid-cols-2 text-[11px] leading-relaxed">
            <div>
              <p className="font-semibold text-slate-800">{legalName}</p>
              <p className="text-slate-500">ИНН: {inn} • ОГРНИП: {ogrn}</p>
              <p className="text-slate-500">{address}</p>
            </div>
            <div className="space-y-1">
              {phone ? <p className="flex items-center gap-1.5">
                <Phone size={12} className="text-slate-400" />
                <a href={phoneHref} className="inline-flex min-h-8 items-center font-semibold text-slate-800 hover:text-emerald-700">
                  {phone}
                </a>
              </p> : null}
              {email ? <p className="flex items-center gap-1.5">
                <Mail size={12} className="text-slate-400" />
                <a href={`mailto:${email}`} className="inline-flex min-h-8 items-center font-semibold text-slate-800 hover:text-emerald-700">
                  {email}
                </a>
              </p> : null}
            </div>
          </div>
        </footer>
      </article>
    </div>
  );
}
