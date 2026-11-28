import DOMPurify from "dompurify";

export const sanitizeLegalHtml = (value: string): string => DOMPurify.sanitize(value, {
  USE_PROFILES: { html: true },
  FORBID_TAGS: ["style", "iframe", "object", "embed", "form", "input", "button"],
  FORBID_ATTR: ["id", "name"],
});
