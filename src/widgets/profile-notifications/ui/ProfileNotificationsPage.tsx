"use client";

import { Suspense } from "react";

import { AuthGuard, PageLoading } from "@/shared/ui";
import { Footer } from "@/widgets/footer";
import { ProfileNotificationsView } from "./ProfileNotificationsView";

export const ProfileNotificationsPage = () => {
  return (
    <>
      <Suspense fallback={<PageLoading />}>
        <AuthGuard fallback={<PageLoading />}>
          <ProfileNotificationsView />
        </AuthGuard>
      </Suspense>
      <Footer />
    </>
  );
};
