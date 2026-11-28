"use client";

import { useEffect, useState } from "react";
import type { AdminCategoryListItemResponse } from "@/entities/admin-category";
import type { AdminDiscountDetailResponse } from "@/entities/admin-discount";
import type { AdminProductListItemResponse } from "@/entities/admin-product";
import { AdminDiscountDetailsView } from "@/widgets/admin-discount-details";
import { AdminDiscountFormView } from "@/widgets/admin-discount-form";

interface DiscountEditorProps {
  categories: AdminCategoryListItemResponse[];
  discount: AdminDiscountDetailResponse;
  products: AdminProductListItemResponse[];
}

export const DiscountEditor = ({ categories, discount, products }: DiscountEditorProps) => {
  const [currentDiscount, setCurrentDiscount] = useState(discount);

  useEffect(() => {
    setCurrentDiscount(discount);
  }, [discount]);

  return (
    <div className="space-y-8">
      <AdminDiscountDetailsView discount={currentDiscount} onDiscountChange={setCurrentDiscount} />
      <AdminDiscountFormView categories={categories} discount={currentDiscount} products={products} />
    </div>
  );
};
