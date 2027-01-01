"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Download, Smartphone } from "lucide-react";
import { STORE_INFO } from "@/shared/config";
import { detectInstallPlatform } from "@/shared/lib/pwa-install";
import { APP_INSTALL_PATH, type StorePlatform } from "@/shared/lib/pwa-install/appStores";
import { createInstallQr } from "@/shared/lib/pwa-install/qr";

interface AppStoreChoiceProps {
  links: Record<StorePlatform, string | null>;
  choose: boolean;
}

export function AppStoreChoice({ links, choose }: AppStoreChoiceProps) {
  const [qr, setQr] = useState<ReturnType<typeof createInstallQr> | null>(null);
  useEffect(() => {
    // Safari on iPad can send a Mac user agent.
    const device = detectInstallPlatform(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
    if (!choose && device !== "desktop") {
      window.location.replace(links[device] ?? "/install");
      return;
    }
    setQr(createInstallQr(window.location.origin, APP_INSTALL_PATH));
  }, [links, choose]);

  const available = links.ios || links.android;
  return (
    <main className="grid min-h-dvh place-items-center bg-gradient-to-br from-emerald-50 via-white to-emerald-100 p-4 text-slate-950">
      <section className="w-full max-w-3xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm sm:grid sm:grid-cols-[1fr_auto]">
        <div className="p-6 sm:p-9">
          <div className="flex items-center gap-3 text-2xl font-extrabold">
            <Image src="/icons/icon-192x192.png?v=20270101" alt="" width={54} height={54} className="rounded-2xl" />
            {STORE_INFO.name}
          </div>
          <h1 className="mt-7 text-2xl font-bold tracking-tight sm:text-3xl">Установите приложение</h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            {available ? "Выберите магазин приложений или установите веб-версию через браузер."
              : "Добавьте магазин на главный экран телефона через браузер."}
          </p>
          <div className="mt-6 grid gap-3">
            {(["ios", "android"] as const).map(platform => {
              const href = links[platform];
              return href && (
                <a key={platform} href={href} className="flex min-h-12 items-center gap-3 rounded-xl bg-emerald-800 px-4 font-semibold text-white hover:bg-emerald-900">
                  <Smartphone size={19} aria-hidden="true" />
                  {platform === "ios" ? "App Store" : "Google Play"}
                  <ArrowUpRight size={18} className="ml-auto" aria-hidden="true" />
                </a>
              );
            })}
            <Link href="/install" className="flex min-h-12 items-center gap-3 rounded-xl bg-emerald-50 px-4 font-semibold text-emerald-900 hover:bg-emerald-100">
              <Download size={19} aria-hidden="true" /> Установить через браузер
            </Link>
          </div>
          <Link href="/" className="mt-6 inline-block text-sm font-semibold text-emerald-800 underline">В магазин</Link>
        </div>
        <div className="hidden w-72 flex-col items-center justify-center bg-slate-50 p-7 sm:flex">
          {qr && <Image src={qr.image} unoptimized width={216} height={216} alt="QR-код для установки приложения" className="rounded-2xl" />}
          <p className="mt-4 text-center text-sm text-slate-700">Наведите камеру телефона на QR-код</p>
        </div>
      </section>
    </main>
  );
}
