import { Suspense } from "react";
import { emptyFavoritesResponse } from "@/entities/favorite";
import { AuthGuard, PageLoading } from "@/shared/ui";
import { Footer } from "@/widgets/footer";
import { ProfileFavoritesView } from "./ProfileFavoritesView";

export const ProfileFavoritesPage = () => {
  return (
    <>
      <AuthGuard fallback={<PageLoading />}>
        <Suspense fallback={<PageLoading />}>
          <ProfileFavoritesView initialFavorites={emptyFavoritesResponse} />
        </Suspense>
      </AuthGuard>
      <Footer />
    </>
  );
};
