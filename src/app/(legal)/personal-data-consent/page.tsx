import type { Metadata } from "next";
import { STORE_INFO } from "@/shared/config";
import { PublicLegalDocument, PERSONAL_DATA_CONSENT_DOC } from "@/widgets/legal-docs";

export const metadata: Metadata = {
  title: `${PERSONAL_DATA_CONSENT_DOC.title} - ${STORE_INFO.name}`,
  description: PERSONAL_DATA_CONSENT_DOC.description,
  openGraph: {
    title: `${PERSONAL_DATA_CONSENT_DOC.title} - ${STORE_INFO.name}`,
    description: PERSONAL_DATA_CONSENT_DOC.description,
    type: "article",
  },
};

export default function Page() {
  return <PublicLegalDocument config={PERSONAL_DATA_CONSENT_DOC} />;
}
