"use client";

import { Suspense } from "react";

import type { ProfileOrderListResponse } from "@/entities/order";
import { AuthGuard, PageLoading } from "@/shared/ui";
import { Footer } from "@/widgets/footer";
import { ProfileOrdersView } from "./ProfileOrdersView";

const emptyOrders: ProfileOrderListResponse = {
  items: [],
  status_counts: {},
  total: 0,
  limit: 10,
  offset: 0,
};

export const ProfileOrdersPage = () => {
  return (
    <Suspense fallback={<PageLoading />}>
      <AuthGuard fallback={<PageLoading />}>
        <ProfileOrdersView initialOrders={emptyOrders} />
        <Footer showAdvantages={false} />
      </AuthGuard>
    </Suspense>
  );
};
