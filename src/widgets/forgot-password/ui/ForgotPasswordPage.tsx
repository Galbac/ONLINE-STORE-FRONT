import Link from "next/link";
import { KeyRound } from "lucide-react";
import { CustomerAccess } from "@/features/customer-access";
import { ROUTES } from "@/shared/config";
import { Container } from "@/shared/ui";
import { Footer } from "@/widgets/footer";

export const ForgotPasswordPage = () => {
  return (
    <>
      <main data-no-mobile-nav className="auth-viewport py-4 lg:min-h-[75vh] lg:py-10 bg-gradient-to-b from-slate-50 to-white">
        <Container className="max-w-4xl">
          <nav className="text-slate-400 mb-8 flex items-center gap-2 text-xs font-semibold">
            <Link className="hover:text-emerald-700 transition" href={ROUTES.HOME} prefetch={false}>
              Главная
            </Link>
            <span>/</span>
            <span className="text-slate-700">Восстановление пароля</span>
          </nav>

          <div className="grid gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
            <CustomerAccess mode="recovery" />

            <aside className="hidden lg:block rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50/70 via-teal-50/40 to-slate-50/30 p-8 shadow-xs space-y-6">
              <div className="flex items-center gap-3">
                <span className="flex size-11 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm shadow-emerald-700/20">
                  <KeyRound size={22} />
                </span>
                <div>
                  <h2 className="text-base font-bold text-slate-900">Безопасный доступ</h2>
                  <p className="text-xs text-slate-500">Подтверждение контакта</p>
                </div>
              </div>

              <div className="space-y-4 text-xs text-slate-600 leading-relaxed pt-2">
                <p>
                  Используйте номер телефона или почту, которые вы подтвердили в профиле.
                </p>
                <p>
                  После проверки вы сможете задать новый пароль для сайта и приложения.
                </p>
              </div>
            </aside>
          </div>
        </Container>
      </main>
      <Footer />
    </>
  );
};
