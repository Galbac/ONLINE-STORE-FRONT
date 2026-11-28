import type { Metadata } from "next";
import { STORE_INFO } from "@/shared/config";
import { PublicLegalDocument, PUBLIC_OFFER_DOC } from "@/widgets/legal-docs";

export const metadata: Metadata = {
  title: `Публичная оферта интернет-магазина - ${STORE_INFO.name}`,
  description: PUBLIC_OFFER_DOC.description,
  openGraph: {
    title: `Публичная оферта интернет-магазина - ${STORE_INFO.name}`,
    description: PUBLIC_OFFER_DOC.description,
    type: "article",
  },
};

export default function Page() {
  return <PublicLegalDocument config={PUBLIC_OFFER_DOC} />;
}
