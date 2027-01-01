import type { Metadata, Viewport } from "next";

export const adminMetadata: Metadata = {
  title: { absolute: "Моя смена · Победа" },
  description: "Заказы, сборка и управление магазином для сотрудников Победы.",
  manifest: "/admin/shift.webmanifest",
  appleWebApp: { capable: true, title: "Моя смена", statusBarStyle: "default" },
  icons: { icon: "/icons/shift-192.png?v=20270101", apple: "/icons/shift-180.png?v=20270101" },
  robots: { index: false, follow: false },
  openGraph: null,
};

export const adminViewport: Viewport = {
  width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#f5f5f8",
};

export const storefrontOrigin = (origin: string) =>
  origin === "https://admin.pobedakiz.ru" ? "https://pobedakiz.ru" : origin;
