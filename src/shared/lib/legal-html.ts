import type { KeyboardEvent } from "react";

export const wrapLegalTablesForDisplay = (html: string): string => html
  .replace(/<table\b([^>]*)>/gi, (_match, attributes) => `<div class="legal-table-scroll" role="region" aria-label="Таблица документа" tabindex="0"><table${attributes}>`)
  .replace(/<\/table\s*>/gi, "</table></div>");


export const handleLegalTableKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.classList.contains("legal-table-scroll")) return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (target.scrollWidth <= target.clientWidth) return;
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  target.scrollLeft += event.key === "ArrowRight" ? 40 : -40;
};
