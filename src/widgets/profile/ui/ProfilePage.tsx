"use client";

import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { profileApi, type ProfileSummaryResponse } from "@/entities/profile";
import { userApi, type UserMeResponse } from "@/entities/user";
import { isApiErrorStatus } from "@/shared/api";
import { ensureAccessToken } from "@/shared/api/client";
import { AuthGuard, clearStoredAuth, Container, getLoginRedirectHref, PageLoading } from "@/shared/ui";
import { Footer } from "@/widgets/footer";
import { ProfileView } from "./ProfileView";

interface ProfilePageState {
  profile: ProfileSummaryResponse | null;
  user: UserMeResponse | null;
  status: "loading" | "ready" | "unauthorized" | "error";
}

export const ProfilePage = () => {
  const pathname = usePathname();
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  useLiveReload("account loyalty orders addresses favorites", () => setAttempt(value => value + 1));
  const [state, setState] = useState<ProfilePageState>({
    profile: null,
    user: null,
    status: "loading",
  });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const abort = () => controller.abort();
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) setAttempt(value => value + 1);
    };

    const loadProfile = async (): Promise<void> => {
      try {
        const accessToken = await ensureAccessToken();
        if (!accessToken || signal.aborted) return;

        const [profile, user] = await Promise.all([
          profileApi.getSummary(accessToken, signal),
          userApi.getMe(accessToken, signal),
        ]);

        if (!signal.aborted) {
          setState({ profile, status: "ready", user });
        }
      } catch (error) {
        if (signal.aborted) {
          return;
        }

        if (isApiErrorStatus(error, 401)) {
          clearStoredAuth();
          setState({ profile: null, user: null, status: "unauthorized" });
          router.replace(getLoginRedirectHref(pathname || "/profile"));
          return;
        }

        setState({ profile: null, user: null, status: "error" });
      }
    };

    window.addEventListener("pagehide", abort);
    window.addEventListener("pageshow", restore);
    if (attempt) setState(current => current.status === "ready" ? current : { ...current, status: "loading" });
    const frame = window.requestAnimationFrame(() => { if (!signal.aborted) void loadProfile(); });

    return () => {
      abort();
      window.cancelAnimationFrame(frame);
      window.removeEventListener("pagehide", abort);
      window.removeEventListener("pageshow", restore);
    };
  }, [pathname, router, attempt]);

  const content =
    state.status === "ready" && state.profile && state.user ? (
      <ProfileView profile={state.profile} user={state.user} />
    ) : state.status === "loading" || state.status === "unauthorized" ? (
      <PageLoading />
    ) : (
      <ProfileError onRetry={() => setAttempt(value => value + 1)} />
    );

  return (
    <>
      <AuthGuard fallback={<PageLoading />}>{content}</AuthGuard>
      <Footer showAdvantages={false} />
    </>
  );
};

const ProfileError = ({ onRetry }: { onRetry: () => void }) => {
  return (
    <main className="bg-bg-primary min-h-[70vh]">
      <Container className="py-10 md:py-14">
        <section className="border-border max-w-2xl rounded-lg border bg-white p-6 shadow-[0_14px_40px_rgb(20_28_18/0.06)] md:p-9">
          <h1 className="text-text-primary text-3xl font-bold">Не удалось загрузить профиль</h1>
          <p className="text-text-secondary mt-4 leading-7">Проверьте соединение и попробуйте ещё раз.</p>
          <button type="button" onClick={onRetry} className="bg-accent-primary text-accent-contrast mt-5 min-h-11 rounded-xl px-4 py-2 text-sm font-bold">
            Повторить загрузку профиля
          </button>
        </section>
      </Container>
    </main>
  );
};
