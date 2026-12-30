"use client";

import { useEffect, useState } from "react";
import type { AdminDiscountDetailResponse } from "@/entities/admin-discount";
import { AdminDiscountDetailsView } from "@/widgets/admin-discount-details";
import { AdminDiscountFormView } from "@/widgets/admin-discount-form";

interface DiscountEditorProps {
  discount: AdminDiscountDetailResponse;
}

export const DiscountEditor = ({ discount }: DiscountEditorProps) => {
  const [currentDiscount, setCurrentDiscount] = useState(discount);

  useEffect(() => {
    setCurrentDiscount(discount);
  }, [discount]);

  return (
    <div className="space-y-8">
      <AdminDiscountDetailsView discount={currentDiscount} onDiscountChange={setCurrentDiscount} />
      <AdminDiscountFormView discount={currentDiscount} />
    </div>
  );
};
