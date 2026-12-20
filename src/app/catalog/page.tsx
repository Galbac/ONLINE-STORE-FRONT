import { cookies } from "next/headers";
import { categoryApi } from "@/entities/category";
import { CatalogPage } from "@/widgets/catalog";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{
    page?: string;
    category_id?: string;
    in_stock?: string;
    has_discount?: string;
    limit?: string;
    min_price?: string;
    max_price?: string;
    sort?: "price_asc" | "price_desc" | "newest" | "popular" | "name_asc" | "name_desc";
    view?: "grid" | "list";
  }>;
}

export async function generateMetadata({ searchParams }: PageProps) {
  const id = Number((await searchParams).category_id);
  if (!Number.isSafeInteger(id) || id < 1) return {};
  const storeId = Number((await cookies()).get("current_store_id")?.value);
  const category = await categoryApi.getById(id, storeId || undefined).catch(() => null);
  if (!category) return {};
  return {
    title: category.seo?.meta_title ? { absolute: category.seo.meta_title } : category.name,
    description: category.seo?.meta_description || category.description,
    alternates: { canonical: `/catalog/${category.slug}` },
  };
}

export default async function Page({ searchParams }: PageProps) {
  return <CatalogPage searchParams={await searchParams} />;
}
