import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { legalDocumentApi } from "@/entities/legal-document";
import { ROUTES } from "@/shared/config";
import { AdminLegalDocumentsView } from "@/widgets/admin-legal-documents";

export const dynamic = "force-dynamic";

export default async function AdminLegalDocumentsPage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("admin_access_token")?.value;

  if (!accessToken) {
    redirect(ROUTES.ADMIN_LOGIN);
  }

  try {
    const documents = await legalDocumentApi.getAdminList(accessToken);
    let initialActiveDoc = null;
    const firstDoc = documents[0];
    if (firstDoc) {
      try {
        initialActiveDoc = await legalDocumentApi.getAdminBySlug(firstDoc.slug, accessToken);
      } catch {
        // Fallback if detail fetch fails
      }
    }
    return (
      <AdminLegalDocumentsView
        initialDocuments={documents}
        initialActiveDoc={initialActiveDoc}
      />
    );
  } catch {
    return (
      <section role="alert" className="space-y-3 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
        <p>Не удалось загрузить список документов.</p>
        <a href={ROUTES.ADMIN_LEGAL_DOCUMENTS} className="font-bold underline">Повторить загрузку</a>
      </section>
    );
  }
}
