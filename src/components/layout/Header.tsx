"use client";

import { StoreBranchSelector, useStoreBranchOptions } from "@/widgets/header/ui/StoreBranchSelector";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { LayoutGrid, MapPin, Phone } from "lucide-react";
import { HeaderSearch } from "./HeaderSearch";
import { ROUTES } from "@/shared/config";
import { useDynamicStoreInfo, useStoreHours } from "@/entities/settings";
import { Container, Logo, PwaInstallButton } from "@/shared/ui";
import { HeaderCartLink } from "@/widgets/header/ui/HeaderCartLink";
import { HeaderFavoritesLink } from "@/widgets/header/ui/HeaderFavoritesLink";
import { HeaderNav } from "@/widgets/header/ui/HeaderNav";
import { HeaderUserLink } from "@/widgets/header/ui/HeaderUserLink";
import { HeaderNotificationsLink } from "@/widgets/header/ui/HeaderNotificationsLink";

interface HeaderProps {
  hideSearchOnMobile?: boolean;
}

export const Header = ({ hideSearchOnMobile = false }: HeaderProps) => {
  const { city: defaultCity, phone, phoneHref } = useDynamicStoreInfo();
  const { isOpenNow: isOperating, workingHours, statusText } = useStoreHours();
  const branchOptions = useStoreBranchOptions();
  const city = branchOptions.selectedStore?.city || defaultCity;
  const showSummary = workingHours && statusText !== workingHours && statusText !== "Круглосуточно";
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const measure = () => document.documentElement.style.setProperty("--store-header-height", `${header.getBoundingClientRect().height}px`);
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    measure();
    return () => observer.disconnect();
  }, []);

  return (
    <header ref={headerRef} className="sticky top-0 z-40 w-full border-b border-slate-200/80 bg-white shadow-xs backdrop-blur-none sm:backdrop-blur-md">
      {/* 1. Верхний микро-бар (стабильно зафиксирован, без прыжков) */}
      <div className="hidden sm:block border-b border-slate-100 bg-slate-50/70 text-xs text-slate-500 py-1.5">
        <Container className="flex items-center justify-between gap-4">
          {/* Город и выбор филиала */}
          <div className="flex min-w-0 items-center gap-2 sm:gap-4">
            {city && <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
              <MapPin size={13} className="text-emerald-600 shrink-0" />
              <span>{city}</span>
            </span>}
            <StoreBranchSelector {...branchOptions} />

            {/* Часы работы и статус доставки */}
            <div className="hidden min-w-0 items-center gap-2.5 lg:inline-flex">
              <span aria-hidden="true" className="text-slate-300 select-none">|</span>
              <div className="inline-flex max-w-full min-w-0 items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-800 shadow-2xs">
                <span className="relative flex h-2 w-2 shrink-0">
                  {isOperating ? <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" /> : null}
                  <span className={`relative inline-flex h-2 w-2 rounded-full ${isOperating ? "bg-emerald-600" : "bg-slate-400"}`} />
                </span>
                <span className="min-w-0 truncate font-bold" title={statusText || workingHours}>{statusText || workingHours || "Режим работы уточняется"}</span>
                {showSummary ? <>
                  <span aria-hidden="true" className="select-none text-slate-300">•</span>
                  <span className="min-w-0 truncate font-medium" title={workingHours}>{workingHours}</span>
                </> : null}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-4">
            <div className="hidden sm:block">
              <PwaInstallButton variant="header" />
            </div>
            {phone ? <a
              className="inline-flex items-center gap-1.5 font-bold text-slate-700 transition hover:text-emerald-700 text-xs shrink-0"
              href={phoneHref}
            >
              <Phone size={13} className="text-emerald-600 shrink-0" />
              <span>{phone}</span>
            </a> : null}
          </div>
        </Container>
      </div>

      {/* 2. Главная навигационная полоса */}
      <Container className="py-2.5 sm:py-3">
        <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-[auto_auto_minmax(200px,1fr)_auto] lg:items-center lg:gap-5">
          <div className="flex items-center justify-between gap-3">
            <Logo />
            <div className="flex items-center gap-2 sm:hidden">
              <StoreBranchSelector {...branchOptions} mobile />
            </div>
          </div>

          <Link
            className="hidden h-11 items-center justify-center gap-2.5 rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white shadow-sm shadow-emerald-700/20 transition-all duration-200 hover:scale-102 hover:bg-emerald-700 active:scale-95 lg:inline-flex shrink-0"
            href={ROUTES.CATALOG}
            prefetch={false}
          >
            <LayoutGrid size={18} />
            Каталог
          </Link>

          {/* Строка поиска */}
          <div className={hideSearchOnMobile ? "hidden w-full lg:block" : "w-full"}>
            <HeaderSearch />
          </div>

          {/* Панель пользователя: скрыта на мобилках и планшетах (< lg), т.к. корзина и избранное есть в BottomNav */}
          <div className="hidden lg:flex items-center gap-1 sm:gap-2 shrink-0">
            <HeaderUserLink />
            <HeaderNotificationsLink />
            <HeaderFavoritesLink />
            <HeaderCartLink />
          </div>
        </div>

        {/* 3. Подменю категорий товаров */}
        <div className="mt-2 hidden border-t border-slate-100/80 pt-2 lg:block">
          <HeaderNav />
        </div>
      </Container>
    </header>
  );
};
