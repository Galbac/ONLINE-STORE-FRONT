"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowDownToLine,
  ArrowUpRight,
  BellRing,
  Check,
  Download,
  Ellipsis,
  Grid2X2,
  Monitor,
  PackageCheck,
  PlusSquare,
  Share,
} from "lucide-react";
import { STORE_INFO, cn } from "@/shared/config";
import { registerServiceWorker } from "@/shared/lib/push-notifications";
import {
  PWA_INSTALL_PROMPT_CHANGED,
  detectInstallPlatform,
  getGlobalDeferredPrompt,
  isAppStandalone,
  setGlobalDeferredPrompt,
  triggerInstallPrompt,
  type BeforeInstallPromptEvent,
  type InstallPlatform,
} from "@/shared/lib/pwa-install";
import { createInstallQr } from "@/shared/lib/pwa-install/qr";
import { Button } from "@/shared/ui/button/Button";

const instructions = {
  ios: [
    {
      title: "Откройте «Поделиться» в Safari",
      text: "Нажмите ⋯, затем «Поделиться». Если кнопка «Поделиться» уже видна, нажмите её сразу.",
      icon: Share,
    },
    {
      title: "Выберите «На экран Домой»",
      text: "Прокрутите список действий. Если нужно, нажмите «Показать больше».",
      icon: PlusSquare,
    },
    {
      title: "Нажмите «Добавить»",
      text: "Оставьте включённым «Открыть как веб-приложение», если есть такой переключатель.",
      icon: Check,
    },
  ],
  android: [
    {
      title: "Откройте меню Chrome ⋮",
      text: "Нажмите три точки ⋮ в меню браузера.",
      icon: Ellipsis,
    },
    {
      title: "Выберите «Установить и создать ярлык»",
      text: "«Установить и создать ярлык» → «Установить». В некоторых версиях — «Добавить на главный экран».",
      icon: PlusSquare,
    },
    {
      title: "Нажмите «Установить»",
      text: "Нажмите «Установить» и откройте приложение с главного экрана.",
      icon: Download,
    },
  ],
  desktop: [
    {
      title: "Откройте меню браузера",
      text: "Используйте Chrome или Edge с поддержкой установки приложений.",
      icon: Ellipsis,
    },
    {
      title: "Найдите «Установить приложение»",
      text: "Пункт может находиться в разделе «Сохранить и поделиться» или рядом с адресом сайта.",
      icon: Download,
    },
    {
      title: "Подтвердите установку",
      text: "Приложение появится среди программ компьютера и будет открываться в отдельном окне.",
      icon: Check,
    },
  ],
};

const safariDesktopInstructions = [
  { title: "Откройте меню «Файл»", text: "В верхней строке меню Safari на Mac.", icon: Ellipsis },
  {
    title: "Выберите «Добавить в Dock»",
    text: "Если такого пункта нет, проверьте обновления Safari и macOS.",
    icon: PlusSquare,
  },
  { title: "Нажмите «Добавить»", text: "Значок магазина появится в панели Dock.", icon: Check },
];

const MenuPreview = ({ platform }: { platform: "ios" | "android" }) => (
  <div
    className="relative mx-auto mt-6 w-full max-w-sm rounded-[1.75rem] border border-slate-200 bg-slate-50 p-3 sm:p-4"
    role="group"
    aria-label="Пример пункта меню для установки"
  >
    <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-slate-300" aria-hidden="true" />
    <div className="mb-4 flex items-center gap-3 px-2">
      <Image
        src="/icon-192x192.png?v=20261129"
        alt=""
        width={42}
        height={42}
        className="rounded-xl bg-[#800024]"
      />
      <div>
        <p className="text-sm font-bold text-slate-900">{STORE_INFO.name}</p>
        <p className="text-xs text-slate-500">Установка приложения</p>
      </div>
    </div>
    <div className="overflow-hidden rounded-2xl bg-white text-sm text-slate-700">
      <div className="m-1 flex items-center justify-between gap-3 rounded-xl border-2 border-emerald-600 bg-emerald-50 px-3 py-3 font-bold text-emerald-900">
        <span>{platform === "ios" ? "На экран «Домой»" : "Установить и создать ярлык"}</span>
        <PlusSquare size={22} className="shrink-0" aria-hidden="true" />
      </div>
    </div>
  </div>
);

export const PwaInstallPage = ({ initialUserAgent = "" }: { initialUserAgent?: string }) => {
  const [platform, setPlatform] = useState<InstallPlatform>(() =>
    detectInstallPlatform(initialUserAgent),
  );
  const [guide, setGuide] = useState<InstallPlatform>(() =>
    detectInstallPlatform(initialUserAgent),
  );
  const [userAgent, setUserAgent] = useState(initialUserAgent);
  const [standalone, setStandalone] = useState(false);
  const [hasPrompt, setHasPrompt] = useState(false);
  const [pending, setPending] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [qr, setQr] = useState<ReturnType<typeof createInstallQr> | null>(null);
  const [qrError, setQrError] = useState(false);
  const pendingRef = useRef(false);

  useEffect(() => {
    const detected = detectInstallPlatform(
      navigator.userAgent,
      navigator.platform,
      navigator.maxTouchPoints,
    );
    setPlatform(detected);
    setGuide(detected);
    setUserAgent(navigator.userAgent);
    setStandalone(isAppStandalone());
    if (detected === "desktop") {
      try {
        setQr(createInstallQr(window.location.origin));
      } catch {
        setQrError(true);
      }
    }
    void registerServiceWorker();
    const sync = () => setHasPrompt(Boolean(getGlobalDeferredPrompt()));
    const beforeInstall = (event: Event) => {
      event.preventDefault();
      setGlobalDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const afterInstall = () => {
      setInstalled(true);
      setGlobalDeferredPrompt(null);
    };
    const display = window.matchMedia("(display-mode: standalone)");
    const syncDisplay = () => setStandalone(isAppStandalone());
    sync();
    window.addEventListener("beforeinstallprompt", beforeInstall);
    window.addEventListener("appinstalled", afterInstall);
    window.addEventListener(PWA_INSTALL_PROMPT_CHANGED, sync);
    display.addEventListener("change", syncDisplay);
    return () => {
      window.removeEventListener("beforeinstallprompt", beforeInstall);
      window.removeEventListener("appinstalled", afterInstall);
      window.removeEventListener(PWA_INSTALL_PROMPT_CHANGED, sync);
      display.removeEventListener("change", syncDisplay);
    };
  }, []);

  const launchInstruction = platform === "desktop"
    ? "Откройте магазин из списка приложений на компьютере."
    : "Нажмите на значок магазина на главном экране.";

  const install = async () => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    try {
      const outcome = await triggerInstallPrompt();
      setMessage(
        outcome === "accepted"
          ? `Установка подтверждена. ${launchInstruction}`
          : outcome === "dismissed"
            ? "Установка отменена. Вы можете повторить её через меню браузера."
            : "Браузер пока не предлагает автоматическую установку. Используйте инструкцию на этой странице.",
      );
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  const desktopLabel = /Windows/i.test(userAgent)
    ? "Windows"
    : /Macintosh|Mac OS X/i.test(userAgent)
      ? "macOS"
      : /CrOS/i.test(userAgent)
        ? "ChromeOS"
        : /Linux/i.test(userAgent)
          ? "Linux"
          : "компьютера";
  const safariDesktop =
    /Macintosh|Mac OS X/i.test(userAgent) &&
    /Safari/i.test(userAgent) &&
    !/Chrome|Chromium|Edg|OPR/i.test(userAgent);
  const guideSteps =
    guide === "desktop" && safariDesktop ? safariDesktopInstructions : instructions[guide];

  return (
    <main
      data-no-mobile-nav
      data-install-platform={platform}
      className="min-h-dvh bg-[radial-gradient(ellipse_at_top_right,#d9eee1_0%,#f3faf5_46%,#f8faf9_100%)] pb-[max(2rem,env(safe-area-inset-bottom))] text-slate-900"
    >
      <div
        className={cn("mx-auto px-4 sm:px-8", platform === "desktop" ? "max-w-6xl" : "max-w-xl")}
      >
        <header className="flex items-center justify-between gap-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-5 sm:py-8">
          <Link
            href="/"
            prefetch={false}
            aria-label={`${STORE_INFO.name} — в магазин`}
            className="flex min-w-0 items-center gap-3"
          >
            <Image
              src="/icon-192x192.png?v=20261129"
              alt=""
              width={64}
              height={64}
              priority
              className="size-12 rounded-2xl bg-[#800024] sm:size-16"
            />
            <span>
              <span className="block text-2xl font-extrabold tracking-tight text-[#800024] sm:text-3xl">
                {STORE_INFO.name}
              </span>
              <span className="block text-xs text-slate-500 sm:text-sm">Установка приложения</span>
            </span>
          </Link>
          <Link
            href="/"
            prefetch={false}
            className="hidden min-h-11 items-center gap-1 text-sm font-semibold text-emerald-800 sm:inline-flex"
          >
            В магазин <ArrowUpRight size={17} aria-hidden="true" />
          </Link>
        </header>

        {standalone || installed ? (
          <section className="mx-auto my-10 max-w-lg rounded-[2rem] bg-white p-6 text-center shadow-sm sm:p-10">
            <Check
              className="mx-auto mb-4 size-12 rounded-full bg-emerald-50 p-2 text-emerald-700"
              aria-hidden="true"
            />
            <h1 className="text-3xl font-extrabold">
              {standalone ? "Вы уже в приложении" : "Приложение установлено"}
            </h1>
            <p className="my-4 text-sm leading-6 text-slate-600">
              {standalone
                ? "Всё готово для покупок. Уведомления и звук можно настроить в профиле."
                : `${launchInstruction} При первом запуске предложим включить уведомления и звук.`}
            </p>
            <Link
              href="/"
              prefetch={false}
              className="inline-flex min-h-12 items-center rounded-xl bg-emerald-700 px-6 font-bold text-white"
            >
              Открыть магазин
            </Link>
          </section>
        ) : (
          <div
            className={cn(
              "grid items-start gap-5 pb-4",
              platform === "desktop" && "lg:grid-cols-[1fr_1.05fr] lg:gap-14 lg:pt-8",
            )}
          >
            <section>
              <h1 className="max-w-lg text-[clamp(2rem,6vw,3.7rem)] leading-[1.06] font-extrabold tracking-tight">
                Магазин всегда
                <br className="hidden lg:block" /> под рукой
              </h1>
              <p className="mt-3 max-w-md text-sm leading-6 text-slate-600 sm:text-base">
                {platform === "ios"
                  ? `Добавьте «${STORE_INFO.name}» на экран «Домой».`
                  : platform === "android"
                    ? `Установите «${STORE_INFO.name}» на телефон.`
                    : `Установите «${STORE_INFO.name}» на компьютер или отсканируйте QR-код телефоном.`}
              </p>
              {platform === "desktop" && (
                <ul className="mt-7 hidden space-y-4 lg:block">
                  {[
                    { icon: Grid2X2, text: "Быстрый доступ с главного экрана" },
                    { icon: PackageCheck, text: "Все ваши заказы под рукой" },
                    { icon: BellRing, text: "Уведомления после подключения" },
                  ].map(({ icon: Icon, text }) => (
                    <li key={text} className="flex items-center gap-3 text-sm font-medium">
                      <span className="rounded-xl bg-emerald-100/70 p-2.5 text-emerald-800">
                        <Icon size={20} aria-hidden="true" />
                      </span>
                      {text}
                    </li>
                  ))}
                </ul>
              )}

              {platform === "desktop" && (
                <section
                  aria-labelledby="install-qr-title"
                  className="mt-8 rounded-[1.75rem] border border-white bg-white p-5 shadow-sm sm:p-6"
                >
                  <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
                    {qr ? (
                      <Image
                        unoptimized
                        src={qr.image}
                        alt="QR-код: открыть страницу установки на телефоне"
                        width={160}
                        height={160}
                        className="size-40 shrink-0"
                      />
                    ) : (
                      <div
                        className="size-40 shrink-0 rounded-xl bg-slate-100"
                        aria-busy={!qrError}
                      />
                    )}
                    <div className="min-w-0">
                      <h2 id="install-qr-title" className="text-xl font-bold">
                        Наведите камеру телефона
                      </h2>
                      <p className="mt-2 text-sm leading-6 text-slate-600">
                        Откроется инструкция для iPhone или Android.
                      </p>
                      {qr && (
                        <a
                          href={qr.url}
                          className="mt-3 block text-xs break-all text-emerald-800 underline underline-offset-4"
                        >
                          {qr.url}
                        </a>
                      )}
                    </div>
                  </div>
                  {qr && (
                    <a
                      href={qr.image}
                      download="pobeda-install-qr.svg"
                      className="mt-4 flex min-h-11 items-center justify-center gap-2 rounded-xl border border-emerald-200 text-sm font-semibold text-emerald-800"
                    >
                      <ArrowDownToLine size={16} aria-hidden="true" />
                      Скачать QR-код
                    </a>
                  )}
                  {qrError && (
                    <p role="alert" className="mt-3 text-sm text-slate-600">
                      Не удалось создать QR-код. Откройте эту страницу на телефоне по адресу в
                      браузере.
                    </p>
                  )}
                </section>
              )}
            </section>

            <section
              aria-labelledby="install-guide-title"
              className="rounded-[2rem] border border-white/80 bg-white/90 p-4 shadow-sm sm:p-6"
            >
              <h2 id="install-guide-title" className="mb-5 text-sm font-semibold text-emerald-800">
                {guide === "ios"
                  ? "Для iPhone и iPad"
                  : guide === "android"
                    ? "Для Android"
                    : `Для ${desktopLabel}`}
              </h2>
              {guide === platform && hasPrompt && platform !== "ios" && (
                <Button
                  disabled={pending}
                  onClick={() => void install()}
                  className="mb-5 h-auto min-h-12 w-full gap-2 py-3"
                >
                  <Download size={18} aria-hidden="true" />
                  {pending ? "Ожидаем подтверждение…" : "Установить приложение"}
                </Button>
              )}
              <ol className="space-y-4">
                {guideSteps.map(({ title, icon: Icon }, index) => (
                  <li key={title} className="flex gap-3">
                    <span
                      className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 font-bold text-emerald-800"
                      aria-hidden="true"
                    >
                      <Icon size={20} />
                    </span>
                    <div>
                      <h3 className="text-base leading-6 font-bold">
                        {index + 1}. {title}
                      </h3>
                      {guide === "ios" && index === 0 && (
                        <p className="mt-1 text-xs leading-5 text-slate-500">
                          Если кнопки нет, сначала нажмите ⋯.
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
              {guide !== "desktop" ? (
                <MenuPreview platform={guide} />
              ) : (
                <div className="mt-6 flex items-center gap-4 rounded-2xl bg-emerald-50 p-5">
                  <Monitor size={40} className="shrink-0 text-emerald-700" aria-hidden="true" />
                  <p className="text-sm leading-6 text-emerald-900">
                    {safariDesktop
                      ? "Открывайте магазин прямо из Dock."
                      : "Приложение откроется в своём окне, без вкладок браузера."}
                  </p>
                </div>
              )}
              {guide === "ios" && (
                <p className="mt-4 text-xs leading-5 text-slate-500">
                  Откройте эту страницу в Safari.
                </p>
              )}
              {guide === "android" && (
                <p className="mt-4 text-xs leading-5 text-slate-500">
                  Откройте эту страницу в Chrome.
                </p>
              )}
              <details className="mt-4 border-t border-slate-100 pt-2 text-sm">
                <summary className="min-h-11 cursor-pointer py-3 font-medium text-slate-600">
                  Нужна другая инструкция?
                </summary>
                <div
                  role="group"
                  aria-label="Выберите устройство"
                  className="mt-2 grid grid-cols-3 gap-1 rounded-xl bg-slate-50 p-1"
                >
                  {(
                    [
                      ["ios", "iPhone / iPad"],
                      ["android", "Android"],
                      ["desktop", "Компьютер"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={guide === value}
                      onClick={() => setGuide(value)}
                      className={cn(
                        "min-h-11 rounded-lg px-1 text-xs font-semibold",
                        guide === value ? "bg-emerald-700 text-white" : "text-slate-600",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="mt-4 space-y-3 text-xs leading-5 text-slate-600">
                  {guideSteps.map(({ title, text }) => (
                    <p key={title}>
                      <strong>{title}.</strong> {text}
                    </p>
                  ))}
                  {guide !== "desktop" && (
                    <p>
                      Если ссылка открылась внутри Telegram или другого приложения, выберите
                      «Открыть в браузере». Расположение пунктов меню может отличаться.
                    </p>
                  )}
                </div>
              </details>
              {message && (
                <p
                  role="status"
                  className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm leading-6 text-emerald-900"
                >
                  {message}
                </p>
              )}
            </section>
          </div>
        )}

        <footer className="space-y-3 pb-3 text-center">
          <Link
            href="/"
            prefetch={false}
            className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald-800 underline underline-offset-4"
          >
            {standalone ? "Перейти в магазин" : "Продолжить в браузере"}
          </Link>
          <p className="mx-auto max-w-lg text-xs leading-5 text-slate-500">
            {standalone
              ? "Уведомления и звук можно изменить в профиле."
              : "При первом запуске предложим настроить уведомления и звук."}
          </p>
        </footer>
      </div>
    </main>
  );
};
