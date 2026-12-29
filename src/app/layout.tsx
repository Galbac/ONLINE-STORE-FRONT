import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { STORE_INFO, STORE_SEO_TITLE } from "@/shared/config";
import { AppProviders } from "./providers";
import "./globals.css";

const inter = Inter({
  subsets: ["latin", "cyrillic"],
  display: "swap",
  variable: "--font-inter",
});

const siteUrl = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "https://eda-pobeda.ru"
).replace(/\/$/, "");

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: `${STORE_SEO_TITLE} - свежесть каждый день`,
    template: `%s | ${STORE_SEO_TITLE}`,
  },
  description: "Онлайн-магазин свежих продуктов с быстрой доставкой и самовывозом.",
  icons: {
    icon: [
      { url: "/favicon.svg?v=20261129", type: "image/svg+xml", sizes: "any" },
      { url: "/favicon-16x16.png?v=20261129", type: "image/png", sizes: "16x16" },
      { url: "/favicon-32x32.png?v=20261129", type: "image/png", sizes: "32x32" },
    ],
    apple: [{ url: "/apple-touch-icon.png?v=20261129", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: STORE_INFO.name,
  },
  formatDetection: {
    telephone: false,
  },
  openGraph: {
    title: `${STORE_SEO_TITLE} - свежесть каждый день`,
    description: "Онлайн-магазин свежих продуктов с быстрой доставкой и самовывозом.",
    url: siteUrl,
    siteName: STORE_SEO_TITLE,
    locale: "ru_RU",
    type: "website",
  },
};

interface RootLayoutProps {
  children: React.ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="ru" className={inter.variable}>
      <head>
        <link rel="manifest" href="/manifest.webmanifest" />
      </head>
      <body
        className={`${inter.className} mobile-bottom-padding bg-slate-50/70 text-slate-900 antialiased selection:bg-emerald-500 selection:text-white`}
      >
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  viewportFit: "cover",
  themeColor: "#059669",
};
