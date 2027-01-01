import Image from "next/image";
import { STORE_INFO } from "@/shared/config";
import { CookieBanner } from "@/shared/ui/cookie-banner";
import { AdminLoginForm } from "@/features/login-admin";

export const AdminLoginPage = () => {
  return (
    <main data-no-mobile-nav className="admin-signin flex min-h-dvh flex-col items-center bg-bg-secondary px-4 pt-[calc(var(--sat)+2rem)] pb-[calc(var(--sab)+2rem)]">
      <div className="my-auto w-full max-w-[440px] space-y-4">
        <div className="overflow-hidden rounded-[1.75rem] border border-border bg-white shadow-[0_18px_46px_rgba(20,28,18,.08)]">
          <header className="space-y-6 px-6 pt-6 pb-10 text-white sm:px-9" style={{ background: "var(--shift-gradient)" }}>
            <div className="flex items-center gap-3 text-xl font-extrabold tracking-tight">
              <Image src="/brand-emblem.png?v=20270101" alt="" width={40} height={40} className="size-10 rounded-[9px] bg-white object-contain" />
              {STORE_INFO.name}
            </div>
            <h1 className="text-[1.65rem] leading-tight font-extrabold tracking-tight sm:text-[1.85rem]">Вход для сотрудников</h1>
          </header>
          <AdminLoginForm />
        </div>
        <CookieBanner isAdmin />
      </div>
    </main>
  );
};
