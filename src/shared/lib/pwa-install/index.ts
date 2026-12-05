export const PWA_OPEN_INSTALL_MODAL = "pwa-open-install-modal";
export const PWA_INSTALL_PROMPT_CHANGED = "pwa-install-prompt-changed";
export type InstallPlatform = "ios" | "android" | "desktop";

export const detectInstallPlatform = (
  userAgent: string,
  platform = "",
  maxTouchPoints = 0,
): InstallPlatform => {
  if (/iphone|ipad|ipod/i.test(userAgent) || (platform === "MacIntel" && maxTouchPoints > 1))
    return "ios";
  return /android/i.test(userAgent) ? "android" : "desktop";
};

export const getInstallUrl = (origin: string): string => new URL("/install", origin).href;

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let globalDeferredPrompt: BeforeInstallPromptEvent | null = null;

export const setGlobalDeferredPrompt = (e: BeforeInstallPromptEvent | null): void => {
  globalDeferredPrompt = e;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PWA_INSTALL_PROMPT_CHANGED));
};

export const getGlobalDeferredPrompt = (): BeforeInstallPromptEvent | null => {
  return globalDeferredPrompt;
};

export const isAppStandalone = (): boolean => {
  if (typeof window === "undefined") {
    return false;
  }
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((window.navigator as unknown as { standalone?: boolean }).standalone)
  );
};

export const isIosDevice = (): boolean => {
  if (typeof window === "undefined") {
    return false;
  }
  return (
    detectInstallPlatform(navigator.userAgent, navigator.platform, navigator.maxTouchPoints) ===
    "ios"
  );
};

export const openPwaInstallModal = (): void => {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(new CustomEvent(PWA_OPEN_INSTALL_MODAL));
};

export const triggerInstallPrompt = async (): Promise<"accepted" | "dismissed" | "unsupported"> => {
  if (globalDeferredPrompt) {
    const prompt = globalDeferredPrompt;
    setGlobalDeferredPrompt(null);
    try {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      return outcome;
    } catch {
      return "unsupported";
    }
  }
  return "unsupported";
};
