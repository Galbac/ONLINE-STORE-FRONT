"use client";

import { useRef, useState } from "react";
import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import type { AdminCategoryListItemResponse } from "@/entities/admin-category";
import { adminProductApi, type AdminProductDetailResponse } from "@/entities/admin-product";
import { AdminApiError, getStoredAdminAccessToken } from "@/shared/api";
import { AdminProductViews } from "@/features/admin-product-views";
import { AdminProductEditForm, AdminProductStores } from "@/features/edit-admin-product";

interface AdminProductEditPageProps {
  canUpdate: boolean;
  canUpdateStock: boolean;
  canDelete: boolean;
  canDeleteUpload: boolean;
  categories: AdminCategoryListItemResponse[];
  product: AdminProductDetailResponse;
}

export const AdminProductEditPage = ({ canUpdate, canUpdateStock, canDelete, canDeleteUpload, categories, product }: AdminProductEditPageProps) => {
  const [currentProduct, setCurrentProduct] = useState(product);
  const requestId = useRef(0);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [removed, setRemoved] = useState(false);
  const refreshProduct = async (): Promise<void> => {
    const request = ++requestId.current;
    try {
      const saved = await adminProductApi.getById(product.id, getStoredAdminAccessToken());
      if (request !== requestId.current) return;
      setRefreshFailed(false);
      setRemoved(false);
      setCurrentProduct(saved);
    } catch (error) {
      if (request !== requestId.current) return;
      if (error instanceof AdminApiError && error.status === 404) {
        setRemoved(true);
        setRefreshFailed(false);
      } else {
        setRefreshFailed(true);
      }
      throw error;
    }
  };
  useLiveReload("catalog", () => {
    if (!removed) void refreshProduct().catch(() => {});
  });

  return (
    <div className="space-y-6">
      {refreshFailed && <p role="alert">Не удалось обновить данные товара. Проверьте остатки перед сохранением.</p>}
      <AdminProductEditForm
        removed={removed}
        viewsButton={removed ? null : <AdminProductViews product={currentProduct} />}
        canUpdate={canUpdate && !removed}
        canDelete={canDelete && !removed}
        canDeleteUpload={canDeleteUpload}
        categories={categories}
        onSaved={refreshProduct}
        product={currentProduct}
      />
      <AdminProductStores key={product.id} canUpdateStock={canUpdateStock && !removed && !refreshFailed} canUpdate={canUpdate && !removed} product={currentProduct} onSaved={refreshProduct} />
    </div>
  );
};
