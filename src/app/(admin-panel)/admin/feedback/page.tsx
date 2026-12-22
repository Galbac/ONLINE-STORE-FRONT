import { loadAdminList, type ListPageProps } from "../loadAdminList";
import { readFilters, feedbackParams } from "./filters";
import AdminFeedbackView, { type FeedbackPage } from "./AdminFeedbackView";

export default async function Page({ searchParams }: ListPageProps) {
  const initialData = await loadAdminList<FeedbackPage>("/api/admin/feedback", searchParams, (params) => feedbackParams(readFilters(params)));
  return <AdminFeedbackView initialData={initialData} />;
}
