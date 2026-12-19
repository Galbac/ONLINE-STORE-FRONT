import { ROUTES } from "./routes";

export const LEGAL_DOCUMENTS = {
  offer: { slug: "offer", href: ROUTES.OFFER, title: "Публичная оферта", badge: "Договор" },
  privacy: { slug: "privacy", href: ROUTES.PRIVACY, title: "Политика конфиденциальности", badge: "152-ФЗ" },
  "personal-data-consent": {
    slug: "personal-data-consent",
    href: ROUTES.PERSONAL_DATA_CONSENT,
    title: "Согласие на обработку персональных данных",
    badge: "152-ФЗ",
  },
  cookies: { slug: "cookies", href: ROUTES.COOKIE_POLICY, title: "Политика использования cookie", badge: "Cookies" },
} as const;
