"use client";

import { useRef, useState } from "react";
import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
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
  const requestId = useRef(0);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const refreshProduct = async (): Promise<void> => {
    const request = ++requestId.current;
    const saved = await adminProductApi.getById(product.id, getStoredAdminAccessToken());
    if (request !== requestId.current) return;
    setRefreshFailed(false);
    setCurrentProduct(saved);
  };
  useLiveReload("catalog", () => {
    void refreshProduct().catch(() => setRefreshFailed(true));
  });

  return (
    <div className="space-y-6">
      {refreshFailed && <p role="alert">Не удалось обновить данные товара. Проверьте остатки перед сохранением.</p>}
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
