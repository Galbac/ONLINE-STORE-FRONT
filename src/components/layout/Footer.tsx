"use client";

import Link from "next/link";
import Image from "next/image";
import { Mail, MapPin, Phone } from "lucide-react";
import { LEGAL_DOCUMENTS, ROUTES, STORE_INFO } from "@/shared/config";
import { useStoreBranch } from "@/entities/delivery";
import { paymentMethodsText, useDynamicStoreInfo } from "@/entities/settings";
import { Container } from "@/shared/ui";
import { StoreScheduleBadge } from "@/widgets/footer/ui/StoreScheduleBadge";

interface FooterLink {
  href: string;
  label: string;
}

export interface FooterProps {
  showAdvantages?: boolean | undefined;
}

export const Footer = ({ showAdvantages: _showAdvantages }: FooterProps = {}) => {
  const { name, phone, phoneHref, email, city: defaultCity, legalName, inn, ogrn, settings } = useDynamicStoreInfo();
  const city = useStoreBranch(state => state.selectedStore?.city) || defaultCity;
  const helpAndDocLinks: FooterLink[] = [
    { href: ROUTES.FEEDBACK, label: "Служба поддержки" },
    ...Object.values(LEGAL_DOCUMENTS).map(({ href, title }) => ({ href, label: title })),
  ];
  return (
    <footer className="hidden lg:block mt-16 border-t border-slate-200 bg-white text-slate-600">
      <Container className="py-12">
        {/* Сетка колонок футера */}
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-2">
          {/* Колонка 1: Логотип, описание сервиса, статус работы магазина */}
          <div className="flex flex-col">
            <Link className="flex items-center gap-2.5" href={ROUTES.HOME} prefetch={false}>
              <span className="flex size-9 items-center justify-center overflow-hidden rounded-xl bg-white p-0.5 shadow-xs">
                <Image src="/favicon-64x64.png?v=20270101" alt="" width={32} height={32} unoptimized className="size-full object-contain" />
              </span>
              <span className="text-xl font-black text-slate-900 tracking-tight">
                {name}
              </span>
            </Link>
            {/* Исправлена типографика: нет опечатки "день!." */}
            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              {STORE_INFO.tagline} Заказывайте любимые продукты онлайн в несколько кликов с быстрой и бережной доставкой до двери.
            </p>
            <div className="mt-4">
              <StoreScheduleBadge />
            </div>
          </div>

          {/* Помощь и документы */}
          <FooterColumn links={helpAndDocLinks} title="Помощь и документы" />

        </div>

        {/* Нижняя часть футера: реквизиты, контакты, платежные системы */}
        <div className="mt-12 flex flex-col gap-6 border-t border-slate-100 pt-8 text-xs text-slate-500 lg:flex-row lg:items-center lg:justify-between">
          {/* Копирайт и реквизиты: исправлен лишний пробел "© 2026 {name}." */}
          <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
            <p className="font-semibold text-slate-700">© 2026 {name}. Все права защищены.</p>
            <p className="text-[11px] text-slate-400">
              {[legalName, inn && `ИНН ${inn}`, ogrn && `${ogrn.length === 13 ? "ОГРН" : "ОГРНИП"} ${ogrn}`].filter(Boolean).join(" · ")}
            </p>
          </div>

          {/* Контакты */}
          <div className="flex min-w-0 flex-wrap items-center gap-4 text-xs font-medium [overflow-wrap:anywhere]">
            {phone ? <a
              className="inline-flex items-center gap-1.5 text-slate-700 transition hover:text-emerald-700"
              href={phoneHref}
            >
              <Phone size={14} className="text-emerald-600 shrink-0" />
              <span>{phone}</span>
            </a> : null}
            {phone && email ? <span aria-hidden="true" className="text-slate-300">•</span> : null}
            {email ? <a
              className="inline-flex items-center gap-1.5 text-slate-700 transition hover:text-emerald-700"
              href={`mailto:${email}`}
            >
              <Mail size={14} className="text-emerald-600 shrink-0" />
              <span className="min-w-0">{email}</span>
            </a> : null}
            {city && (phone || email) ? <span aria-hidden="true" className="text-slate-300">•</span> : null}
            {city && <span className="inline-flex items-center gap-1.5 text-slate-500">
              <MapPin size={14} className="text-emerald-600 shrink-0" />
              <span>{city}</span>
            </span>}
          </div>

          {settings && <div className="flex min-w-0 flex-col items-start gap-1.5 lg:items-end">
            {settings.online_payment_enabled && <div className="flex flex-wrap items-center justify-end gap-1.5 py-0.5">
              {/* МИР */}
              <div className="inline-flex h-6.5 shrink-0 items-center justify-center rounded-md border border-emerald-200 bg-white px-2 py-0.5 shadow-2xs">
                <span className="font-black italic tracking-tighter text-emerald-600 text-[11px] leading-none">МИР</span>
              </div>
              {/* СБП */}
              <div className="inline-flex h-6.5 shrink-0 items-center gap-1 rounded-md border border-indigo-200 bg-white px-2 py-0.5 shadow-2xs">
                <span className="flex size-3 items-center justify-center rounded-sm bg-gradient-to-tr from-amber-500 via-rose-500 to-indigo-600 text-[7px] font-black text-white leading-none">⚡</span>
                <span className="font-extrabold tracking-tight text-slate-800 text-[11px] leading-none">СБП</span>
              </div>
              {/* SberPay */}
              <div className="inline-flex h-6.5 shrink-0 items-center rounded-md border border-emerald-300 bg-emerald-600 px-2 py-0.5 shadow-2xs text-white">
                <span className="font-black tracking-tight text-[10px] leading-none">SberPay</span>
              </div>
              {/* T-Pay */}
              <div className="inline-flex h-6.5 shrink-0 items-center rounded-md border border-amber-300 bg-amber-400 px-2 py-0.5 shadow-2xs text-slate-950">
                <span className="font-black tracking-tight text-[10px] leading-none">T-Pay</span>
              </div>
              {/* Visa */}
              <div className="inline-flex h-6.5 shrink-0 items-center rounded-md border border-slate-200 bg-white px-1.5 py-0.5 shadow-2xs">
                <span className="font-black italic tracking-wider text-blue-700 text-[11px] leading-none">VISA</span>
              </div>
              {/* Mastercard */}
              <div className="inline-flex h-6.5 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 shadow-2xs">
                <div className="flex -space-x-1">
                  <span className="size-2 rounded-full bg-rose-500 opacity-90" />
                  <span className="size-2 rounded-full bg-amber-400 opacity-90" />
                </div>
                <span className="font-bold text-[9px] tracking-tight text-slate-700 leading-none">Mastercard</span>
              </div>
            </div>}
            <p className="text-[11px] text-slate-600 lg:text-right">
              {paymentMethodsText(settings.online_payment_enabled, settings.pay_on_delivery_enabled)}
            </p>
          </div>}
        </div>
      </Container>
    </footer>
  );
};

interface FooterColumnProps {
  title: string;
  links: FooterLink[];
}

const FooterColumn = ({ title, links }: FooterColumnProps) => {
  return (
    <div>
      <h2 className="mb-3.5 text-xs font-bold tracking-wider text-slate-900 uppercase">{title}</h2>
      <ul className="space-y-2 text-xs">
        {links.map((link) => (
          <li key={link.href}>
            <Link
              className="text-slate-500 transition-colors duration-150 hover:text-emerald-700"
              prefetch={false}
              href={link.href}
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
};
