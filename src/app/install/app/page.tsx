import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { PublicStoreSettingsResponse } from "@/entities/settings";
import { API_BASE_URL, API_ENDPOINTS } from "@/shared/api/endpoints";
import { detectInstallPlatform } from "@/shared/lib/pwa-install";
import { storeListing } from "@/shared/lib/pwa-install/appStores";
import { AppStoreChoice } from "@/widgets/pwa-install";

export const metadata: Metadata = {
  title: "Скачать приложение",
  description: "Установите приложение магазина на iPhone или Android.",
};

async function loadSettings(): Promise<PublicStoreSettingsResponse | null> {
  try {
    const response = await fetch(new URL(API_ENDPOINTS.ADMIN.PUBLIC_SETTINGS, API_BASE_URL), {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export default async function AppInstallPage({
  searchParams,
}: {
  searchParams: Promise<{ platform?: string }>;
}) {
  const [requestHeaders, query, settings] = await Promise.all([headers(), searchParams, loadSettings()]);
  const home = settings?.mobile_home;
  const links = {
    ios: storeListing("ios", home?.app_store_url),
    android: storeListing("android", home?.google_play_url),
  };
  const choose = query.platform === "choose";
  const device = detectInstallPlatform(requestHeaders.get("user-agent") ?? "");
  if (!choose && device !== "desktop") {
    redirect(links[device] ?? "/install");
  }
  return <AppStoreChoice links={links} choose={choose} />;
}
