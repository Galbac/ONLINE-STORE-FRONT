import { safeLocalStorage } from "./safe-storage";

const visitorKey = "grocery_product_visitor";
let temporaryId: string | undefined;

export function getVisitorId() {
  const saved = safeLocalStorage.getItem(visitorKey);
  if (saved && /^[0-9a-f]{32}$/.test(saved)) return saved;
  temporaryId ??= Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  safeLocalStorage.setItem(visitorKey, temporaryId);
  return temporaryId;
}
