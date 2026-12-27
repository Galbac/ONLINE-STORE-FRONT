import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { productApi } from "@/entities/product";
import { isApiErrorStatus } from "@/shared/api";
import { ProductPage } from "@/widgets/product";

const getProduct = cache(async (slug: string) => {
  const storeId = Number((await cookies()).get("current_store_id")?.value);
  const selectedStoreId = Number.isInteger(storeId) && storeId > 0 ? storeId : undefined;
  const product = await productApi.getBySlug(slug, {
    ...(selectedStoreId ? { store_id: selectedStoreId } : {}),
    with_breadcrumbs: true,
    with_similar: false,
  }).catch((error) => {
    if (isApiErrorStatus(error, 404)) notFound();
    throw error;
  });
  return { product, selectedStoreId };
});

export async function generateMetadata({ params }: PageProps) {
  const { product } = await getProduct((await params).slug);
  return {
    title: product.seo?.meta_title ? { absolute: product.seo.meta_title } : product.name,
    description: product.seo?.meta_description || product.description,
  };
}

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{
    slug: string;
  }>;
}

export default async function Page({ params }: PageProps) {
  const { product, selectedStoreId } = await getProduct((await params).slug);
  return <ProductPage product={product} selectedStoreId={selectedStoreId} />;
}
