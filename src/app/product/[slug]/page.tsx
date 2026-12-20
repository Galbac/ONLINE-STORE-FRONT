import { cookies } from "next/headers";
import { productApi } from "@/entities/product";

export async function generateMetadata({ params }: PageProps) {
  const storeId = Number((await cookies()).get("current_store_id")?.value);
  const product = await productApi.getBySlug((await params).slug, storeId ? { store_id: storeId } : {}).catch(() => null);
  if (!product) return {};
  return {
    title: product.seo?.meta_title ? { absolute: product.seo.meta_title } : product.name,
    description: product.seo?.meta_description || product.description,
  };
}
import { ProductPage } from "@/widgets/product";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{
    slug: string;
  }>;
}

export default async function Page({ params }: PageProps) {
  const { slug } = await params;

  return <ProductPage slug={slug} />;
}
