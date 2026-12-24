export function DeliveryPointLink({ latitude, longitude }: {
  latitude?: number | null;
  longitude?: number | null;
}) {
  if (latitude == null || longitude == null) return null;
  return <a href={`https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=18/${latitude}/${longitude}`}
    target="_blank" rel="noreferrer" className="inline-block py-2 text-sm font-semibold text-accent-primary underline">
    Открыть точку доставки на карте
  </a>;
}
