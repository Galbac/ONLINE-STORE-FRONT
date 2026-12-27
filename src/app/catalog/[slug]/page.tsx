import { cookies } from "next/headers";
import { cache } from "react";
import { notFound } from "next/navigation";
import { categoryApi } from "@/entities/category";
import { isApiErrorStatus } from "@/shared/api";
import { CatalogPage } from "@/widgets/catalog";

const getCategory = cache(async (slug: string) => {
  const storeId = Number((await cookies()).get("current_store_id")?.value);
  return categoryApi.getBySlug(slug, storeId || undefined).catch(error => {
    if (isApiErrorStatus(error, 404)) notFound();
    throw error;
  });
});

export async function generateMetadata({ params }: PageProps) {
  const category = await getCategory((await params).slug);
  return {
    title: category.seo?.meta_title ? { absolute: category.seo.meta_title } : category.name,
    description: category.seo?.meta_description || category.description,
  };
}

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{
    slug: string;
  }>;
  searchParams: Promise<{
    page?: string;
    limit?: string;
    in_stock?: string;
    sort?: "price_asc" | "price_desc" | "newest" | "popular" | "name_asc" | "name_desc";
    view?: "grid" | "list";
  }>;
}

export default async function Page({ params, searchParams }: PageProps) {
  const [{ slug }, resolvedSearchParams] = await Promise.all([params, searchParams]);

  const category = await getCategory(slug);
  return <CatalogPage categoryName={category.name} searchParams={{ ...resolvedSearchParams, category_id: String(category.id) }} />;
}
