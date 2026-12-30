import Link from "next/link";
import { VerifyOtpForm } from "@/features/verify-register-otp";
import { ROUTES } from "@/shared/config";
import { Container } from "@/shared/ui";
import { Footer } from "@/widgets/footer";
import { ShieldCheck, MailCheck, Clock } from "lucide-react";

export const RegisterVerifyPage = () => {
  return (
    <>
      <main data-no-mobile-nav className="auth-panel auth-viewport lg:min-h-[75vh] lg:bg-gradient-to-b lg:from-slate-50 lg:to-white lg:py-10">
        <Container className="max-w-4xl">
          <nav className="text-slate-400 mb-8 hidden lg:flex items-center gap-2 text-xs font-semibold">
            <Link className="hover:text-emerald-700 transition" href={ROUTES.HOME} prefetch={false}>
              Главная
            </Link>
            <span>/</span>
            <Link className="hover:text-emerald-700 transition" href={ROUTES.REGISTER}>
              Регистрация
            </Link>
            <span>/</span>
            <span className="text-slate-700">Подтверждение регистрации</span>
          </nav>

          <div className="grid gap-10 lg:grid-cols-[1.2fr_0.8fr] lg:items-start">
            <VerifyOtpForm />

            <aside className="hidden lg:block rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50/70 via-teal-50/40 to-slate-50/30 p-8 shadow-xs space-y-6">
              <div className="flex items-center gap-3">
                <span className="flex size-11 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm shadow-emerald-700/20">
                  <ShieldCheck size={22} />
                </span>
                <div>
                  <h2 className="text-base font-bold text-slate-900">Безопасность аккаунта</h2>
                  <p className="text-xs text-slate-500">Защита от спама и взлома</p>
                </div>
              </div>

              <div className="space-y-4 pt-2">
                <div className="flex items-start gap-3.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white border border-emerald-200/70 text-emerald-700 shadow-2xs">
                    <MailCheck size={18} />
                  </span>
                  <div>
                    <p className="text-xs font-bold text-slate-800">Как подтвердить регистрацию</p>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                      Введите код из последнего письма или СМС. Если выбрали звонок, позвоните с указанного при регистрации телефона.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white border border-emerald-200/70 text-emerald-700 shadow-2xs">
                    <Clock size={18} />
                  </span>
                  <div>
                    <p className="text-xs font-bold text-slate-800">Повторный запрос</p>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                      Если время вышло, запросите новый код или номер для звонка. Никому не сообщайте код.
                    </p>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </Container>
      </main>
      <div className="hidden lg:block"><Footer /></div>
    </>
  );
};
