"use client";

import { Suspense } from "react";

import type { ProfileOrderListResponse } from "@/entities/order";
import { AuthGuard } from "@/shared/ui";
import { Footer } from "@/widgets/footer";
import { ProfileOrdersView } from "./ProfileOrdersView";

const emptyOrders: ProfileOrderListResponse = {
  items: [],
  status_counts: {},
  total: 0,
  limit: 20,
  offset: 0,
};

export const ProfileOrdersPage = () => {
  return (
    <Suspense fallback={null}>
      <AuthGuard>
        <ProfileOrdersView initialOrders={emptyOrders} />
        <Footer showAdvantages={false} />
      </AuthGuard>
    </Suspense>
  );
};
