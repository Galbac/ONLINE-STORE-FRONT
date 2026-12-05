import type { Metadata } from "next";
import { headers } from "next/headers";
import { PwaInstallPage } from "@/widgets/pwa-install";

export const metadata: Metadata = {
  title: "Установка приложения",
  description: "Как установить приложение магазина на iPhone, Android или компьютер.",
};

export default async function InstallPage() {
  const requestHeaders = await headers();
  return <PwaInstallPage initialUserAgent={requestHeaders.get("user-agent") ?? ""} />;
}
