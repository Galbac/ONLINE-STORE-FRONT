"use client";

import { useState } from "react";
import type { AdminCategoryListItemResponse } from "@/entities/admin-category";
import { adminProductApi, type AdminProductDetailResponse } from "@/entities/admin-product";
import { getStoredAdminAccessToken } from "@/shared/api";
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
  const [storesRevision, setStoresRevision] = useState(0);
  const handleSaved = async (leaving: boolean): Promise<void> => {
    const saved = await adminProductApi.getById(product.id, getStoredAdminAccessToken());
    setCurrentProduct(saved);
    // A navigation save still needs to submit the modified store forms.
    if (!leaving) setStoresRevision(value => value + 1);
  };
  const handleStoreSaved = async (): Promise<void> => {
    const saved = await adminProductApi.getById(product.id, getStoredAdminAccessToken());
    setCurrentProduct(saved);
  };
  return (
    <div className="space-y-6">
      <AdminProductEditForm
        canUpdate={canUpdate}
        canDelete={canDelete}
        canDeleteUpload={canDeleteUpload}
        categories={categories}
        onSaved={handleSaved}
        product={currentProduct}
      />
      <AdminProductStores key={storesRevision} canUpdate={canUpdate} productId={product.id} onSaved={handleStoreSaved} />
    </div>
  );
};
