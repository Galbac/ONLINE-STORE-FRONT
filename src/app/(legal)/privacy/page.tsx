import type { Metadata } from "next";
import { STORE_INFO } from "@/shared/config";
import { PublicLegalDocument, PRIVACY_POLICY_DOC } from "@/widgets/legal-docs";

export const metadata: Metadata = {
  title: `${PRIVACY_POLICY_DOC.title} - ${STORE_INFO.name}`,
  description: PRIVACY_POLICY_DOC.description,
  openGraph: {
    title: `${PRIVACY_POLICY_DOC.title} - ${STORE_INFO.name}`,
    description: PRIVACY_POLICY_DOC.description,
    type: "article",
  },
};

export default function Page() {
  return <PublicLegalDocument config={PRIVACY_POLICY_DOC} />;
}
