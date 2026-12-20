import type { Metadata } from "next";
import { STORE_SEO_TITLE } from "@/shared/config";
import { PublicLegalDocument, PUBLIC_OFFER_DOC } from "@/widgets/legal-docs";

export const metadata: Metadata = {
  title: PUBLIC_OFFER_DOC.title,
  description: PUBLIC_OFFER_DOC.description,
  openGraph: {
    title: `${PUBLIC_OFFER_DOC.title} - ${STORE_SEO_TITLE}`,
    description: PUBLIC_OFFER_DOC.description,
    type: "article",
  },
};

export default function Page() {
  return <PublicLegalDocument config={PUBLIC_OFFER_DOC} />;
}
