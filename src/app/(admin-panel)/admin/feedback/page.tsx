import { notificationTarget, type ListPageProps } from "../loadAdminList";
import AdminFeedbackView from "./AdminFeedbackView";

export default async function Page({ searchParams }: ListPageProps) {
  const ticket = notificationTarget((await searchParams).ticket);
  return <AdminFeedbackView key={ticket} ticket={ticket} />;
}
