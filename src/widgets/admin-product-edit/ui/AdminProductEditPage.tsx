"use client";

import { useState } from "react";
import type { AdminCategoryListItemResponse } from "@/entities/admin-category";
import { adminProductApi, type AdminProductDetailResponse } from "@/entities/admin-product";
import { getStoredAdminAccessToken } from "@/shared/api";
import { AdminProductViews } from "@/features/admin-product-views";
import { AdminProductEditForm, AdminProductStores } from "@/features/edit-admin-product";

interface AdminProductEditPageProps {
  canUpdate: boolean;
  canDelete: boolean;
  canDeleteUpload: boolean;
  categories: AdminCategoryListItemResponse[];
  product: AdminProductDetailResponse;
}

export const AdminProductEditPage = ({ canUpdate, canDelete, canDeleteUpload, categories, product }: AdminProductEditPageProps) => {
  const [currentProduct, setCurrentProduct] = useState(product);
  const refreshProduct = async (): Promise<void> => {
    const saved = await adminProductApi.getById(product.id, getStoredAdminAccessToken());
    setCurrentProduct(saved);
  };
  return (
    <div className="space-y-6">
      <AdminProductEditForm
        viewsButton={<AdminProductViews product={currentProduct} />}
        canUpdate={canUpdate}
        canDelete={canDelete}
        canDeleteUpload={canDeleteUpload}
        categories={categories}
        onSaved={refreshProduct}
        product={currentProduct}
      />
      <AdminProductStores key={product.id} canUpdate={canUpdate} product={currentProduct} onSaved={refreshProduct} />
    </div>
  );
};
