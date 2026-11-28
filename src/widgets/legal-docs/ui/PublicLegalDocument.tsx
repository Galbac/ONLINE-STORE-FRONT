import { notFound } from "next/navigation";
import { legalDocumentApi } from "@/entities/legal-document";
import { isApiErrorStatus } from "@/shared/api";
import type { LegalDocumentConfig } from "../types";
import { LegalDocLayout } from "./LegalDocLayout";

export const PublicLegalDocument = async ({ config }: { config: LegalDocumentConfig }) => {
  const doc = await legalDocumentApi.getPublic(config.slug).catch((error: unknown) => {
    if (isApiErrorStatus(error, 404)) notFound();
    throw error;
  });
  const updatedAt = doc.updated_date ? new Date(doc.updated_date) : null;
  return <LegalDocLayout document={{
    ...config,
    title: doc.title,
    description: doc.description ?? "",
    sections: [],
    revisionIsoDate: updatedAt ? new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(updatedAt) : config.revisionIsoDate,
    effectiveDate: updatedAt
      ? updatedAt.toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", year: "numeric" })
      : config.effectiveDate,
  }} contentHtml={doc.content_html} />;
};
