import { legalDocumentApi } from "@/entities/legal-document";
import { isApiErrorStatus } from "@/shared/api";
import type { LegalDocumentConfig } from "../types";
import { LiveLegalDocument } from "./LiveLegalDocument";

export const PublicLegalDocument = async ({ config }: { config: LegalDocumentConfig }) => {
  const doc = await legalDocumentApi.getPublic(config.slug).catch((error: unknown) => {
    if (isApiErrorStatus(error, 404)) return null;
    throw error;
  });
  return <LiveLegalDocument config={{ ...config, sections: [] }} initial={doc} />;
};
