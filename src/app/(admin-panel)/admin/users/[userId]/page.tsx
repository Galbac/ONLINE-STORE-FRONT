import { toPageSize } from "@/shared/lib/pagination";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { adminAuthApi } from "@/entities/admin-auth";
import { adminUserApi } from "@/entities/admin-user";
import { ROUTES } from "@/shared/config";
import { AdminUserDetailsView } from "@/widgets/admin-user-details";

interface AdminUserDetailsRouteProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  params: Promise<{
    userId: string;
  }>;
}

export const dynamic = "force-dynamic";

export default async function Page({ params, searchParams }: AdminUserDetailsRouteProps) {
  const { userId } = await params;
  const parsedUserId = Number(userId);
  const query = await searchParams;
  const requestedPage = Number(Array.isArray(query.page) ? query.page[0] : query.page);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;

  if (!Number.isInteger(parsedUserId) || parsedUserId < 1) {
    notFound();
  }

  const cookieStore = await cookies();
  const accessToken = cookieStore.get("admin_access_token")?.value;

  if (!accessToken) {
    redirect(ROUTES.ADMIN_LOGIN);
  }

  try {
    const [currentUser, user, orders] = await Promise.all([
      adminAuthApi.getMe(accessToken),
      adminUserApi.getById(parsedUserId, accessToken),
      adminUserApi.getOrders(
        parsedUserId,
        {
          limit: String(toPageSize(query.limit)),
          page: String(page),
        },
        accessToken,
      ),
    ]);

    return <AdminUserDetailsView currentUser={currentUser} initialOrders={orders} initialUser={user} />;
  } catch {
    return (
      <section className="border-border bg-bg-primary shadow-soft rounded-lg border p-5 sm:p-6">
        <h1 className="text-text-primary text-2xl font-bold">Карточка пользователя</h1>
        <p className="text-text-secondary mt-3 leading-7">
          Не удалось загрузить пользователя. Обновите страницу или вернитесь к списку.
        </p>
      </section>
    );
  }
}
