import type { InstallPlatform } from ".";

export const APP_INSTALL_PATH = "/install/app";

export type StorePlatform = Exclude<InstallPlatform, "desktop">;

export function storeListing(platform: StorePlatform, value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  const host = platform === "ios" ? "apps.apple.com" : "play.google.com";
  if (raw.length > 2048 || !raw.toLowerCase().startsWith(`https://${host}/`) || /[\s\\]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (platform === "ios") {
      if (!/^\/(?:[a-z]{2}\/)?app\/(?:[^/]+\/)?id[1-9]\d*\/?$/i.test(url.pathname)) return null;
    } else {
      const ids = url.searchParams.getAll("id");
      if (!/^\/store\/apps\/details\/?$/.test(url.pathname) ||
          ids.length !== 1 || !/^[a-z]\w*(?:\.[a-z]\w*)+$/i.test(ids[0] ?? "")) return null;
    }
    return url.href;
  } catch {
    return null;
  }
}
