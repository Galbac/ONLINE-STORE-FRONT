"use client";

import { safeLocalStorage } from "@/shared/lib/safe-storage";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Cookie } from "lucide-react";

import { LEGAL_DOCUMENTS } from "@/shared/config";

const COOKIE_CONSENT_STORAGE_KEY = "pobeda_cookie_consent";

export const CookieBanner = ({ isAdmin = false }: { isAdmin?: boolean }) => {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    setIsVisible(safeLocalStorage.getItem(COOKIE_CONSENT_STORAGE_KEY) !== "accepted");
  }, []);

  const handleAccept = (): void => {
    safeLocalStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, "accepted");
    setIsVisible(false);
  };

  if (!isVisible) {
    return null;
  }

  if (isAdmin) {
    return (
      <section aria-label="Cookies на сайте" className="mx-auto flex w-full max-w-4xl flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border border-border bg-white px-4 py-3 text-sm print:hidden">
        <div className="min-w-0 flex-1 basis-60">
          <p className="font-semibold text-text-primary">Cookies нужны для входа и сохранения сеанса сотрудника.</p>
          <div className="flex flex-wrap gap-x-4 font-medium text-accent-primary">
            {[LEGAL_DOCUMENTS.cookies, LEGAL_DOCUMENTS.privacy].map(item => (
              <Link key={item.href} href={item.href} className="inline-flex min-h-10 items-center underline underline-offset-2">{item.title}</Link>
            ))}
          </div>
        </div>
        <button className="min-h-11 grow rounded-xl bg-accent-light px-5 font-bold text-accent-primary hover:underline sm:grow-0" type="button" onClick={handleAccept}>Понятно</button>
      </section>
    );
  }

  return (
    <section data-store-prompt="cookie" className="fixed right-4 bottom-4 left-4 z-50 mx-auto max-h-[calc(100dvh-2rem)] max-w-5xl overflow-y-auto rounded-lg border border-border bg-bg-primary p-4 shadow-[0_18px_60px_rgb(20_28_18/0.18)] md:right-6 md:bottom-6 md:left-auto md:w-[520px]">
      <div className="grid gap-4 md:grid-cols-[32px_1fr_auto] md:items-start">
        <span className="text-accent-primary hidden md:block">
          <Cookie size={28} />
        </span>
        <div>
          <h2 className="text-base font-bold">Cookies на сайте</h2>
          <p className="text-text-secondary mt-2 text-sm leading-6">
            Мы используем cookies для работы сайта, авторизации, корзины, оформления заказов и улучшения сервиса.
          </p>
          <div className="mt-3 flex flex-wrap gap-3 text-sm font-semibold">
            <Link className="text-accent-primary hover:text-accent-hover" href={LEGAL_DOCUMENTS.cookies.href}>
              {LEGAL_DOCUMENTS.cookies.title}
            </Link>
            <Link className="text-accent-primary hover:text-accent-hover" href={LEGAL_DOCUMENTS.privacy.href}>
              {LEGAL_DOCUMENTS.privacy.title}
            </Link>
          </div>
        </div>
        <button
          className="bg-accent-primary text-accent-contrast hover:bg-accent-hover h-11 rounded-lg px-5 text-sm font-bold transition"
          type="button"
          onClick={handleAccept}
        >
          Понятно
        </button>
      </div>
    </section>
  );
};
