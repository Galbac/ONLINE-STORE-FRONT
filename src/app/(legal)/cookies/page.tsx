import type { Metadata } from "next";
import { STORE_INFO, STORE_SEO_NAME, STORE_SEO_TITLE } from "@/shared/config";
import { COOKIES_POLICY_DOC, PublicLegalDocument } from "@/widgets/legal-docs";

const description = COOKIES_POLICY_DOC.description.replace(`«${STORE_INFO.name}»`, `«${STORE_SEO_NAME}»`);

export const metadata: Metadata = {
  title: COOKIES_POLICY_DOC.title,
  description,
  openGraph: {
    title: `${COOKIES_POLICY_DOC.title} - ${STORE_SEO_TITLE}`,
    description,
    type: "article",
  },
};

export default function Page() {
  return <PublicLegalDocument config={COOKIES_POLICY_DOC} />;
}
