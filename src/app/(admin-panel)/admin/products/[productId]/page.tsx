import Link from "next/link";
import { AdminApiError } from "@/shared/api";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { adminCategoryApi } from "@/entities/admin-category";
import { adminProductApi } from "@/entities/admin-product";
import { adminAuthApi } from "@/entities/admin-auth";
import { ROUTES } from "@/shared/config";
import { AdminProductEditPage } from "@/widgets/admin-product-edit";

interface AdminProductEditRouteProps {
  params: Promise<{
    productId: string;
  }>;
}

export const dynamic = "force-dynamic";

export default async function Page({ params }: AdminProductEditRouteProps) {
  const { productId } = await params;
  const parsedProductId = Number(productId);

  if (!Number.isInteger(parsedProductId) || parsedProductId < 1) {
    notFound();
  }

  const cookieStore = await cookies();
  const accessToken = cookieStore.get("admin_access_token")?.value;

  if (!accessToken) {
    redirect(ROUTES.ADMIN_LOGIN);
  }

  try {
    const [product, categories, currentUser] = await Promise.all([
      adminProductApi.getById(parsedProductId, accessToken).catch(error => {
        if (error instanceof AdminApiError && error.status === 404) return null;
        throw error;
      }),
      adminCategoryApi.getAll(accessToken),
      adminAuthApi.getMe(accessToken),
    ]);

    if (!product) {
      return (
        <section className="rounded-2xl border border-border bg-bg-primary p-5 sm:p-8">
          <h1 className="text-2xl font-bold text-text-primary">Товар не найден</h1>
          <p className="mt-2 text-text-secondary">Возможно, товар уже удалён. Найдите нужный товар по названию или артикулу.</p>
          <Link className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-accent-primary px-5 font-bold text-accent-contrast" href={ROUTES.ADMIN_PRODUCTS}>
            К списку товаров
          </Link>
        </section>
      );
    }

    const can = (permission: string) => currentUser.role === "admin" || currentUser.permissions.includes(permission);
    return (
      <AdminProductEditPage
        canUpdate={can("admin:products:update") && can("admin:products:stock:update")}
        canUpdateStock={can("admin:products:stock:update")}
        canDelete={can("admin:products:delete")}
        canDeleteUpload={can("admin:uploads:delete")}
        categories={categories}
        product={product}
      />
    );
  } catch {
    return (
      <section className="border-border bg-bg-primary rounded-lg border p-5 shadow-soft sm:p-6">
        <h1 className="text-2xl font-bold text-text-primary">Редактирование товара</h1>
        <p className="text-text-secondary mt-3 leading-7">
          Не удалось загрузить товар. Обновите страницу или <Link className="underline" href={ROUTES.ADMIN_PRODUCTS}>вернитесь к списку</Link>.
        </p>
      </section>
    );
  }
}
