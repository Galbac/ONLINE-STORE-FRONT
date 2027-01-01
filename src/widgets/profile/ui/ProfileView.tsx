"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  Bell,
  CalendarClock,
  ChevronRight,
  ClipboardList,
  Cookie,
  FileText,
  ShieldCheck,
  Eye,
  EyeOff,
  Headphones,
  MessageSquareText,
  KeyRound,
  Pencil,
  Percent,
  ReceiptText,
  ShoppingBag,
  Trash2,
  Truck,
  UserRound,
  WalletCards,
} from "lucide-react";
import { ProfileAddressCard } from "@/widgets/profile-addresses";
import type { ProfileSummaryResponse } from "@/entities/profile";
import type { UserMeResponse } from "@/entities/user";
import { useProfileEmail } from "@/features/customer-access";
import { userApi } from "@/entities/user";
import { LEGAL_DOCUMENTS, ROUTES } from "@/shared/config";
import { extractErrorMessage } from "@/shared/api";
import { useDynamicStoreInfo } from "@/entities/settings";
import { formatPhoneMask } from "@/shared/lib/format/phone";
import { toPriceFormat } from "@/shared/lib/format";
import { Container } from "@/shared/ui";
import { useUnreadNotifications } from "@/hooks/useUnreadNotifications";
import { ProfileLogoutButton } from "./ProfileLogoutButton";
import { DeleteAccountModal } from "./DeleteAccountModal";
import { PhoneVerificationModal } from "./PhoneVerificationModal";
import { ProfileEditModal } from "./ProfileEditModal";
import { profilePhone } from "../model/profileEdit";

interface ProfileViewProps {
  profile: ProfileSummaryResponse;
  user: UserMeResponse;
}

const serviceBenefits = [
  {
    title: "Качество продуктов",
    text: "Только свежие и проверенные товары каждый день",
    icon: BadgeCheck,
  },
  {
    title: "Доставка",
    text: "Быстрая доставка на дом и в удобное время",
    icon: Truck,
  },
  {
    title: "Выгодные цены",
    text: "Лучшие предложения и акции для вас",
    icon: Percent,
  },
  {
    title: "Поддержка клиентов",
    text: "Отправьте обращение по вашему заказу",
    icon: Headphones,
  },
] as const;

export const ProfileView = ({ profile, user: initialUser }: ProfileViewProps) => {
  const { name, legalName, inn, ogrn, city, phone } = useDynamicStoreInfo();
  const [currentUser, setCurrentUser] = useState<UserMeResponse>(initialUser);
  useEffect(() => { setCurrentUser(initialUser); }, [initialUser]);
  const lastOrder = profile.recent_orders[0] ?? profile.active_order ?? null;

  return (
    <main className="bg-bg-primary min-h-[70vh] animate-in fade-in-0 duration-200">
      <Container className="py-4 md:py-8">
        <nav className="text-text-secondary mb-8 hidden items-center gap-2 text-sm lg:flex">
          <Link className="hover:text-accent-primary" href={ROUTES.HOME} prefetch={false}>
            Главная
          </Link>
          <span>/</span>
          <span>Профиль</span>
        </nav>

        <div className="mb-5 flex items-center justify-between gap-2 md:mb-10 md:gap-5">
          <h1 className="text-text-primary text-2xl font-bold min-[380px]:text-3xl md:text-5xl">Мой профиль</h1>
          <ProfileLogoutButton />
        </div>

        <section className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.9fr)]">
          <ProfileCard
            profile={profile}
            user={currentUser}
            onUserUpdated={(updated) => setCurrentUser(updated)}
          />
          <StatsCard stats={profile.stats} lastOrderDate={lastOrder?.created_at ?? null} />
        </section>

        <section className="border-border mt-12 hidden gap-5 rounded-lg border bg-white p-5 shadow-[0_12px_34px_rgb(20_28_18/0.05)] md:grid md:grid-cols-2 xl:grid-cols-4">
          {serviceBenefits.map((benefit) => {
            const Icon = benefit.icon;

            return (
              <div className="flex items-start gap-4" key={benefit.title}>
                <span className="bg-bg-hover text-accent-primary grid size-12 shrink-0 place-items-center rounded-full">
                  <Icon size={28} />
                </span>
                <div>
                  <p className="font-bold">{benefit.title}</p>
                  <p className="text-text-secondary mt-2 text-sm leading-6">{benefit.text}</p>
                </div>
              </div>
            );
          })}
        </section>

        {/* Мобильный раздел помощи и документов (вместо тяжелого веб-футера) */}
        <section className="mt-10 lg:hidden">
          <h2 className="text-text-primary mb-4 text-xl font-bold">Помощь</h2>
          <div className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden divide-y divide-slate-100 shadow-2xs">
            <Link
              href={ROUTES.FEEDBACK}
              className="flex items-center justify-between p-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
            >
              <div className="flex items-center gap-3">
                <span className="flex size-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                  <Headphones size={16} />
                </span>
                <span>Служба поддержки и обратная связь</span>
              </div>
              <ChevronRight size={16} className="text-slate-400" />
            </Link>

            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between p-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <span>Юридические документы</span>
                <ChevronRight
                  className="text-slate-400 transition-transform group-open:rotate-90"
                  size={16}
                />
              </summary>
              <div className="divide-y divide-slate-100 border-t border-slate-100">
                <Link
                  href={LEGAL_DOCUMENTS.offer.href}
                  className="flex items-center justify-between p-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex size-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                      <FileText size={16} />
                    </span>
                    <span>{LEGAL_DOCUMENTS.offer.title}</span>
                  </div>
                  <ChevronRight className="text-slate-400" size={16} />
                </Link>

                <Link
                  href={LEGAL_DOCUMENTS.privacy.href}
                  className="flex items-center justify-between p-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex size-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                      <ShieldCheck size={16} />
                    </span>
                    <span>{LEGAL_DOCUMENTS.privacy.title}</span>
                  </div>
                  <ChevronRight className="text-slate-400" size={16} />
                </Link>

                <Link
                  href={LEGAL_DOCUMENTS["personal-data-consent"].href}
                  className="flex items-center justify-between p-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex size-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                      <FileText size={16} />
                    </span>
                    <span>{LEGAL_DOCUMENTS["personal-data-consent"].title}</span>
                  </div>
                  <ChevronRight className="text-slate-400" size={16} />
                </Link>

                <Link
                  href={LEGAL_DOCUMENTS.cookies.href}
                  className="flex items-center justify-between p-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex size-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                      <Cookie size={16} />
                    </span>
                    <span>{LEGAL_DOCUMENTS.cookies.title}</span>
                  </div>
                  <ChevronRight className="text-slate-400" size={16} />
                </Link>
              </div>
            </details>
          </div>

          <div className="mt-6 text-center text-[11px] text-slate-400 space-y-1 pb-4">
            <p className="font-semibold text-slate-500">© 2026 {name}. Все права защищены.</p>
            <p>{legalName} · ИНН {inn} · ОГРНИП {ogrn}</p>
            <p>г. {city}{phone ? ` · ${formatPhoneMask(phone)}` : ""}</p>
          </div>
        </section>
      </Container>
    </main>
  );
};

interface ProfileCardProps {
  profile: ProfileSummaryResponse;
  user: UserMeResponse;
  onUserUpdated: (user: UserMeResponse) => void;
}

const profileRowClass = "grid grid-cols-[76px_minmax(0,1fr)] min-[380px]:grid-cols-[96px_minmax(0,1fr)] sm:grid-cols-[116px_minmax(0,1fr)] items-center gap-1 text-[13px] min-[380px]:gap-2 min-[380px]:text-sm";

const ProfileCard = ({ profile, user, onUserUpdated }: ProfileCardProps) => {
  const email = user.email ?? "";
  const [isEditing, setIsEditing] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const verification = useProfileEmail(updated => {
    onUserUpdated(updated);
    setShowEmail(false);
    setShowPhone(false);
    setIsEditing(false);
  }, () => setIsEditing(true));
  const unreadNotificationCount = useUnreadNotifications();
  const [showPhone, setShowPhone] = useState(false);
  const [showEmail, setShowEmail] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(user.marketing_consent ?? false);
  useEffect(() => { setMarketingConsent(user.marketing_consent ?? false); }, [user.marketing_consent]);
  const [isUpdatingMarketing, setIsUpdatingMarketing] = useState(false);
  const [marketingError, setMarketingError] = useState<string | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

  const handleToggleMarketing = async (checked: boolean) => {
    setIsUpdatingMarketing(true);
    setMarketingError(null);
    try {
      const updatedUser = await userApi.updateMarketingConsent(checked);
      setMarketingConsent(updatedUser.marketing_consent ?? false);
      onUserUpdated(updatedUser);
    } catch (error: unknown) {
      setMarketingError(extractErrorMessage(error, "Не удалось сохранить настройки рассылки. Попробуйте ещё раз."));
    } finally {
      setIsUpdatingMarketing(false);
    }
  };

  return (
    <section className="border-border rounded-lg border bg-white p-4 shadow-[0_14px_40px_rgb(20_28_18/0.06)] sm:p-6 xl:p-9">
      <div className="grid min-w-0 grid-cols-1 gap-6 md:grid-cols-[80px_minmax(0,1fr)] xl:grid-cols-[112px_minmax(0,1fr)]">
        <span className="bg-accent-primary text-accent-contrast hidden size-20 shrink-0 place-items-center rounded-full md:grid xl:size-28">
          <UserRound size={58} className="size-11 xl:size-14" />
        </span>
        <div className="min-w-0 space-y-4">
          <div className={profileRowClass}>
            <span className="text-text-secondary">
              <span className="sr-only md:not-sr-only">Имя:</span>
              <span className="bg-accent-primary text-accent-contrast grid size-11 place-items-center rounded-full md:hidden">
                <UserRound size={24} />
              </span>
            </span>
            <span className="text-text-primary text-base font-bold [overflow-wrap:anywhere] md:text-sm">{[user.name, user.patronymic, user.surname].filter(Boolean).join(" ")}</span>
          </div>

          <div className={profileRowClass}>
            <span className="text-text-secondary">Телефон:</span>
            <div className="flex min-w-0 items-center justify-between gap-1 min-[380px]:gap-2 sm:justify-start">
              <span className="text-text-primary font-bold font-mono text-xs [overflow-wrap:anywhere] sm:text-sm">
                {showPhone ? profilePhone(user.phone) : maskPhone(user.phone)}
              </span>
              <button
                type="button"
                onClick={() => setShowPhone(!showPhone)}
                className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-slate-600 hover:bg-slate-100"
                aria-pressed={showPhone}
                title={showPhone ? "Скрыть номер" : "Показать номер"}
              >
                {showPhone ? <Eye size={15} /> : <EyeOff size={15} />}
              </button>
            </div>
          </div>

          <div className={profileRowClass}>
            <span className="text-text-secondary">Почта:</span>
            <div className="flex min-w-0 items-center justify-between gap-1 min-[380px]:gap-2 sm:justify-start">
              <span className="text-text-primary font-bold break-all text-xs sm:text-sm">
                {email ? (showEmail ? email : maskEmail(email)) : "Не указан"}
              </span>
              {email ? (
                <button
                  type="button"
                  onClick={() => setShowEmail(!showEmail)}
                  className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-slate-600 hover:bg-slate-100"
                  aria-pressed={showEmail}
                  title={showEmail ? "Скрыть email" : "Показать email"}
                >
                  {showEmail ? <Eye size={15} /> : <EyeOff size={15} />}
                </button>
              ) : null}
            </div>
          </div>

          <div className={`${profileRowClass} max-lg:hidden`}>
            <span className="text-text-secondary">Дата регистрации:</span>
            <span className="text-text-primary font-medium text-xs sm:text-sm">
              {formatDateTime(user.created_at)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="button" disabled={isUpdatingMarketing}
              onClick={() => setIsEditing(true)}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-bold text-slate-800 hover:bg-slate-50">
              <Pencil size={16} /> Изменить данные
            </button>
            {!(user.is_phone_verified ?? user.is_verified) && (
              <button type="button" disabled={isUpdatingMarketing} onClick={() => setIsVerifying(true)}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-sm font-semibold text-emerald-800 hover:underline">
                <ShieldCheck size={16} /> Подтвердить номер
              </button>
            )}
          </div>
          {email && (user.is_email_verified
            ? <span className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-800"><ShieldCheck size={16} /> Почта подтверждена</span>
            : verification.button(email))}
          {isEditing && (
            <ProfileEditModal user={user} onVerify={verification.start} onClose={() => setIsEditing(false)} onSaved={(updated) => {
              onUserUpdated(updated);
              setShowEmail(false);
              setShowPhone(false);
              setIsEditing(false);
            }} />
          )}
          {verification.dialog}
          <PhoneVerificationModal key={user.phone} isOpen={isVerifying} phone={user.phone}
            onClose={() => setIsVerifying(false)} onSuccess={onUserUpdated} />

          <ProfileAddressCard initialAddress={profile.default_address ?? null} initialCount={profile.stats.addresses_count} />

          {/* Маркетинговые рассылки с интерактивным переключателем 38-ФЗ */}
          <div className="pt-3 border-t border-slate-100">
            <label className="flex items-center justify-between gap-4 cursor-pointer select-none group">
              <div>
                <span className="block text-xs font-bold text-slate-900 group-hover:text-emerald-700 transition">
                  Рассылки и акции (38-ФЗ «О рекламе»)
                </span>
                <span className="block text-[11px] text-slate-500 mt-0.5">
                  {marketingConsent
                    ? "Вы получаете персональные скидки и закрытые спецпредложения"
                    : "Рекламные сообщения и промо-рассылки отключены"}
                </span>
              </div>
              <input
                type="checkbox"
                disabled={isUpdatingMarketing}
                checked={marketingConsent}
                onChange={(e) => handleToggleMarketing(e.target.checked)}
                className="size-4.5 rounded text-emerald-600 accent-emerald-600 cursor-pointer"
              />
            </label>
            {marketingError ? (
              <p role="alert" className="mt-2 text-xs text-rose-700">{marketingError}</p>
            ) : null}
          </div>

          <Link
            href={ROUTES.PROFILE_NOTIFICATIONS}
            prefetch={false}
            className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-left transition hover:border-emerald-200 hover:bg-emerald-50/50 lg:hidden"
            aria-label={
              unreadNotificationCount > 0
                ? `Уведомления, непрочитанных: ${unreadNotificationCount}`
                : "Настройки уведомлений о заказах"
            }
          >
            <span className="flex min-w-0 items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-emerald-100/80 text-emerald-700">
                <Bell size={18} />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-bold text-slate-900">Уведомления</span>
                <span
                  className={`mt-0.5 block text-[11px] ${unreadNotificationCount > 0 ? "font-semibold text-rose-600" : "text-slate-500"}`}
                >
                  {unreadNotificationCount > 0
                    ? `${unreadNotificationCount} непрочитанных уведомлений`
                    : "Настройки уведомлений о заказах"}
                </span>
              </span>
            </span>
            <ChevronRight className="shrink-0 text-slate-400" size={18} />
          </Link>
          <Link
            href={ROUTES.FEEDBACK_HISTORY}
            prefetch={false}
            className="mt-2 flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-sm font-bold transition hover:border-emerald-200 hover:bg-emerald-50/50"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-emerald-100/80 text-emerald-700">
              <MessageSquareText aria-hidden size={18} />
            </span>
            Мои обращения
            <ChevronRight aria-hidden className="ml-auto shrink-0 text-slate-400" size={18} />
          </Link>
        </div>
      </div>

      {/* Настройки безопасности и смена пароля */}
      <div className="mt-8 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100/80 text-emerald-700">
              <KeyRound size={20} />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900">Безопасность аккаунта</p>
              <p className="text-xs text-slate-500">{user.has_password === false ? "Для входа в этот профиль на сайте и в приложении" : "Изменение текущего пароля"}</p>
            </div>
          </div>
          <Link
            className="inline-flex h-9 items-center justify-center rounded-lg bg-emerald-600 px-4 text-xs font-bold text-white shadow-2xs transition hover:bg-emerald-700 active:scale-95"
            href={ROUTES.PROFILE_CHANGE_PASSWORD}
            prefetch={false}
          >
            {user.has_password === false ? "Задать пароль" : "Сменить пароль"}
          </Link>
        </div>
      </div>

      {/* Лаконичная кнопка удаления аккаунта */}
      <div className="mt-6 flex justify-end pt-4 border-t border-slate-100">
        <button
          type="button"
          onClick={() => setIsDeleteModalOpen(true)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-500 hover:text-rose-700 transition cursor-pointer"
        >
          <Trash2 size={14} />
          <span>Удалить аккаунт</span>
        </button>
      </div>

      {/* Модалки верификации и удаления */}
      {isDeleteModalOpen && (
        <DeleteAccountModal isOpen onClose={() => setIsDeleteModalOpen(false)} />
      )}
    </section>
  );
};

interface StatsCardProps {
  stats: ProfileSummaryResponse["stats"];
  lastOrderDate: string | null;
}

const StatsCard = ({ stats, lastOrderDate }: StatsCardProps) => {
  return (
    <section className="border-border rounded-lg border bg-white p-4 shadow-[0_14px_40px_rgb(20_28_18/0.06)] sm:p-6 xl:p-9 flex flex-col">
      <h2 className="text-text-primary text-2xl font-bold">Статистика заказов</h2>

      {stats.orders_count === 0 ? (
        <div className="my-auto flex flex-col items-center justify-center rounded-2xl border border-dashed border-emerald-200 bg-emerald-50/40 p-6 sm:p-8 text-center mt-6">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 mb-3 shadow-xs">
            <ShoppingBag size={28} />
          </div>
          <h3 className="text-base font-bold text-slate-900">Вы еще не совершали покупок</h3>
          <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-600">
            Выберите товары в каталоге и оформите первый заказ. Здесь появятся история и статусы покупок.
          </p>
          <Link
            href={ROUTES.CATALOG}
            prefetch={false}
            className="mt-5 inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-xs font-bold text-white shadow-sm shadow-emerald-700/20 hover:bg-emerald-700 active:scale-95 transition"
          >
            Перейти в каталог
          </Link>
        </div>
      ) : (
        <div className="mt-9 space-y-8">
          <StatRow
            icon={<ReceiptText size={28} />}
            label="Всего заказов"
            value={String(stats.orders_count)}
          />
          <StatRow
            icon={<WalletCards size={28} />}
            label="Оплачено за вычетом возвратов"
            value={stats.total_spent == null ? "—" : toPriceFormat(stats.total_spent)}
          />
          <StatRow
            icon={<ClipboardList size={28} />}
            label="Средний чек до возвратов"
            value={stats.paid_orders_count > 0 ? toPriceFormat(stats.average_order_value) : "—"}
          />
          <StatRow
            icon={<CalendarClock size={28} />}
            label="Последний заказ"
            value={lastOrderDate ? formatDate(lastOrderDate) : "Пока нет"}
          />
        </div>
      )}
    </section>
  );
};

interface StatRowProps {
  icon: ReactNode;
  label: string;
  value: string;
}

const StatRow = ({ icon, label, value }: StatRowProps) => {
  return (
    <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-5">
      <span className="bg-bg-hover text-accent-primary grid size-14 place-items-center rounded-full border border-green-100">
        {icon}
      </span>
      <span>
        <span className="text-text-secondary block text-sm">{label}</span>
        <span className="text-text-primary mt-2 block text-2xl font-bold break-words">{value}</span>
      </span>
    </div>
  );
};

const maskPhone = (phone: string): string => {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  if (!/^\+7\d{10}$/.test(phone)) return `***${digits.slice(-2)}`;
  const start = digits.slice(-10, -7);
  const end = digits.slice(-2);
  return `+7 (${start}) ***-**-${end}`;
};

const maskEmail = (email: string): string => {
  if (!email || !email.includes("@")) return email;
  const [localPart, domain] = email.split("@");
  if (!localPart || !domain) return email;
  if (localPart.length <= 2) {
    return `${localPart[0]}***@${domain}`;
  }
  const first = localPart[0];
  const last = localPart[localPart.length - 1];
  return `${first}***${last}@${domain}`;
};

const formatDateTime = (value: string): string => {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
};

const formatDate = (value: string): string => {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(value));
};
