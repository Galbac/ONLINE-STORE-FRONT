export const STORE_INFO = {
  address: "ул. Победы, 87А, Кизляр",
  city: "Кизляр",
  email: "info@eda-pobeda.ru",
  name: "Победа",
  legalName: "ИП Магомедов А. М.",
  inn: "054702841980",
  ogrn: "324054700018920",
  phone: "+7 (928) 519-14-85",
  phoneHref: "tel:+79285191485",
  tagline: "Свежесть каждый день!",
  workingHours: "Ежедневно 08:00–22:00",
  ordersOnline: "Заказы онлайн 24/7",
} as const;

export const STORE_SEO_NAME = `${STORE_INFO.name} ${STORE_INFO.city}`;
export const STORE_SEO_TITLE = `Магазин ${STORE_SEO_NAME}`;
