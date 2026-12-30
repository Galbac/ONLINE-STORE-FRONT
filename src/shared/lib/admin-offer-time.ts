const moscow = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Moscow",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function offerDateInput(value?: string | null): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  const fields = Object.fromEntries(moscow.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${fields.year}-${fields.month}-${fields.day}T${fields.hour}:${fields.minute}`;
}

export function offerDatePayload(form: FormData, name: string, original?: string | null): string | null {
  const value = form.get(name);
  if (!value || typeof value !== "string") return null;
  // A minute-precision editor must preserve seconds on unrelated changes.
  if (original && offerDateInput(original) === value) return original;
  return `${value}+03:00`;
}

export type OfferPeriod = {
  is_active: boolean;
  starts_at?: string | null;
  ends_at?: string | null;
  usage_limit?: number | null;
  usage_count?: number;
};

export function offerStatus(offer: OfferPeriod, now: number) {
  if (!offer.is_active) return "Выключено";
  if (offer.ends_at && Date.parse(offer.ends_at) <= now) return "Срок истёк";
  if (offer.starts_at && Date.parse(offer.starts_at) > now) return "Запланировано";
  if (offer.usage_limit != null && (offer.usage_count ?? 0) >= offer.usage_limit) return "Лимит исчерпан";
  return "Действует";
}
