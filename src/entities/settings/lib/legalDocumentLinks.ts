import { ROUTES } from "@/shared/config";
import type { PublicStoreSettingsResponse } from "../types";

const resolveLink = (value: string | null | undefined, fallback: string): string => {
  const href = value?.trim();
  if (!href || href.startsWith("//") || /[\u0000-\u001f\u007f\\]/.test(href)) return fallback;
  try {
    const url = new URL(href, "https://store.invalid");
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return fallback;
    return /^[a-z][a-z\d+.-]*:/i.test(href) || href.startsWith("/") ? href : `/${href}`;
  } catch {
    return fallback;
  }
};

export const getLegalDocumentLinks = (settings: Pick<PublicStoreSettingsResponse,
  "privacy_policy_url" | "user_agreement_url" | "personal_data_consent_url"
> | null | undefined) => ({
  privacyHref: resolveLink(settings?.privacy_policy_url, ROUTES.PRIVACY),
  offerHref: resolveLink(settings?.user_agreement_url, ROUTES.OFFER),
  personalDataConsentHref: resolveLink(settings?.personal_data_consent_url, ROUTES.PERSONAL_DATA_CONSENT),
});
