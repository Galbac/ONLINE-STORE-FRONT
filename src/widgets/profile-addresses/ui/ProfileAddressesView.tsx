"use client";

import { Pagination, useListPagination } from "@/shared/ui/pagination";
import { confirmAction } from "@/shared/ui/action-dialog";
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Info, MapPin, Plus } from "lucide-react";
import {
  profileApi,
  type AddressListResponse,
  type AddressResponse,
} from "@/entities/profile";
import { extractErrorMessage } from "@/shared/api";
import { ROUTES } from "@/shared/config";
import { Container, getStoredAccessToken } from "@/shared/ui";
import { ProfileSidebar } from "@/widgets/profile-sidebar";
import type { Address } from "../types";
import { AddressCard } from "./AddressCard";
import { AddressModal } from "./AddressModal";

interface ProfileAddressesViewProps {
  initialAddresses?: AddressListResponse;
}

const mapResponseToAddress = (item: AddressResponse): Address => ({
  id: String(item.id),
  city: item.city || "г. Кизляр",
  street: item.street,
  house: item.house,
  building: item.building ?? undefined,
  apartment: item.apartment ?? undefined,
  entrance: item.entrance ?? undefined,
  floor: item.floor ?? undefined,
  intercom: item.intercom ?? undefined,
  comment: item.comment ?? undefined,
  isDefault: item.is_default,
});

const sortAddresses = (items: Address[]): Address[] => {
  if (items.length === 0) return [];
  return [...items].sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
};

export const ProfileAddressesView = ({ initialAddresses }: ProfileAddressesViewProps) => {
  const { page, setPage, limit, changeLimit } = useListPagination();
  const [pages, setPages] = useState(0);
  const [addresses, setAddresses] = useState<Address[]>(() => {
    if (initialAddresses?.items && initialAddresses.items.length > 0) {
      return sortAddresses(initialAddresses.items.map(mapResponseToAddress));
    }
    return [];
  });

  const [isMounted, setIsMounted] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingAddress, setEditingAddress] = useState<Address | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isPending, startTransition] = useTransition();

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setIsMounted(true);
    let subscribed = true;
    const token = getStoredAccessToken();
    if (!token) {
      setIsLoading(false);
      return;
    }
    profileApi.getAddresses(token, { limit, offset: (page - 1) * limit })
      .then((res) => {
        if (subscribed) {
          setPages(Math.ceil(res.total / limit));
          if (!res.items.length && page > 1) setPage(Math.max(1, Math.ceil(res.total / limit)));
          setAddresses(sortAddresses(res.items.map(mapResponseToAddress)));
        }
      })
      .catch((error: unknown) => {
        if (subscribed) setErrorMessage(extractErrorMessage(error, "Не удалось загрузить адреса."));
      })
      .finally(() => {
        if (subscribed) setIsLoading(false);
      });
    return () => { subscribed = false; };
  }, [page, limit, setPage]);

  const reloadAddresses = async (token: string) => {
    const response = await profileApi.getAddresses(token, { limit, offset: (page - 1) * limit });
    setPages(Math.ceil(response.total / limit));
    if (!response.items.length && page > 1) setPage(Math.max(1, Math.ceil(response.total / limit)));
    setAddresses(sortAddresses(response.items.map(mapResponseToAddress)));
  };

  const handleOpenAddModal = () => {
    setErrorMessage(null);
    setEditingAddress(null);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (addr: Address) => {
    setErrorMessage(null);
    setEditingAddress(addr);
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingAddress(null);
  };

  const handleSaveAddress = async (formData: Omit<Address, "id">, addressId?: string) => {
    if (isSubmitting) return false;
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const token = getStoredAccessToken();
      if (!token) throw new Error("Войдите в аккаунт, чтобы сохранить адрес.");
      const payload = {
        city: formData.city,
        street: formData.street,
        house: formData.house,
        building: formData.building ?? null,
        apartment: formData.apartment ?? null,
        entrance: formData.entrance ?? null,
        floor: formData.floor ?? null,
        intercom: formData.intercom ?? null,
        comment: formData.comment ?? null,
        is_default: formData.isDefault,
      };
      if (addressId) await profileApi.updateAddress(Number(addressId), payload, token);
      else await profileApi.createAddress(payload, token);
      await reloadAddresses(token);
      handleCloseModal();
      return true;
    } catch (error: unknown) {
      setErrorMessage(extractErrorMessage(error, "Не удалось сохранить адрес."));
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSelectDefault = (address: Address) => {
    if (address.isDefault || isPending) return;
    startTransition(async () => {
      setErrorMessage(null);
      try {
        const token = getStoredAccessToken();
        if (!token) throw new Error("Войдите в аккаунт, чтобы изменить адрес.");
        await profileApi.updateAddress(Number(address.id), { is_default: true }, token);
        await reloadAddresses(token);
      } catch (error: unknown) {
        setErrorMessage(extractErrorMessage(error, "Не удалось изменить основной адрес."));
      }
    });
  };

  const handleDelete = async (address: Address) => {
    if (isPending || !await confirmAction("Удалить сохранённый адрес доставки?")) return;
    startTransition(async () => {
      setErrorMessage(null);
      try {
        const token = getStoredAccessToken();
        if (!token) throw new Error("Войдите в аккаунт, чтобы удалить адрес.");
        await profileApi.deleteAddress(Number(address.id), token);
        await reloadAddresses(token);
      } catch (error: unknown) {
        setErrorMessage(extractErrorMessage(error, "Не удалось удалить адрес."));
      }
    });
  };

  return (
    <main className="bg-bg-primary min-h-[70vh] py-6 sm:py-8">
      <Container>
        {/* Breadcrumbs */}
        <nav className="text-text-secondary mb-6 flex flex-wrap items-center gap-2 text-sm">
          <Link className="hover:text-emerald-600 transition-colors" href={ROUTES.HOME}>
            Главная
          </Link>
          <span className="text-slate-400">/</span>
          <Link className="hover:text-emerald-600 transition-colors" href={ROUTES.PROFILE}>
            Профиль
          </Link>
          <span className="text-slate-400">/</span>
          <span className="text-slate-900 font-medium">Адреса доставки</span>
        </nav>

        {/* Layout: Sidebar on left, Content on right */}
        <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-8 items-start">
          <ProfileSidebar activeItem="addresses" />

          <div className="min-w-0 space-y-6">
            {/* Header section: Header button is rendered ONLY when addresses.length > 0 */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-slate-200/80">
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">
                  Адреса доставки
                </h1>
                <p className="mt-1 text-sm text-slate-500">
                  Управляйте адресами доставки и выбирайте основной адрес для быстрого оформления
                  заказа
                </p>
              </div>

              {isMounted && !isLoading && addresses.length > 0 ? (
                <button
                  type="button"
                  onClick={handleOpenAddModal}
                  className="inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-emerald-600 text-white font-medium text-sm hover:bg-emerald-700 active:scale-[0.98] transition-all duration-200 shadow-xs shrink-0 cursor-pointer"
                >
                  <Plus size={18} />
                  <span>Добавить адрес</span>
                </button>
              ) : null}
            </div>

            {errorMessage && !isModalOpen ? (
              <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{errorMessage}</p>
            ) : null}

            {/* Content states: Skeleton / Saved Addresses / Empty State */}
            {!isMounted || isLoading ? (
              <div className="space-y-4">
                <div className="h-32 rounded-2xl bg-slate-100 animate-pulse border border-slate-200/60" />
                <div className="h-32 rounded-2xl bg-slate-100 animate-pulse border border-slate-200/60" />
              </div>
            ) : addresses.length > 0 ? (
              <div className="space-y-4">
                {addresses.map((address) => (
                  <AddressCard
                    key={address.id}
                    address={address}
                    isPending={isPending}
                    onSelectDefault={handleSelectDefault}
                    onEdit={handleOpenEditModal}
                    onDelete={handleDelete}
                  />
                ))}
              </div>
            ) : (
              /* Empty state with CTA button */
              <div className="rounded-2xl border border-slate-200/80 bg-white p-8 sm:p-12 text-center shadow-xs">
                <div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 mb-4">
                  <MapPin size={32} />
                </div>
                <h2 className="text-xl font-bold text-slate-900">Адресов пока нет</h2>
                <p className="mt-2 max-w-md mx-auto text-sm text-slate-500 leading-relaxed">
                  Добавьте адрес доставки, чтобы быстрее оформлять заказы и рассчитывать стоимость
                  доставки.
                </p>
                <button
                  type="button"
                  onClick={handleOpenAddModal}
                  className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-medium text-sm hover:bg-emerald-700 active:scale-[0.98] transition-all duration-200 shadow-xs cursor-pointer"
                >
                  <Plus size={18} />
                  <span>Добавить адрес</span>
                </button>
              </div>
            )}

            <Pagination page={page} pages={pages} limit={limit} onLimitChange={changeLimit} onPageChange={setPage} disabled={isSubmitting || isPending} />
            {/* Helper tip: Shown ONLY when addresses.length >= 2 */}
            {isMounted && !isLoading && addresses.length >= 2 ? (
              <div className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4 sm:p-5 flex items-start gap-3.5 transition-all">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                  <Info size={20} />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Как выбрать адрес для доставки
                  </h2>
                  <p className="mt-0.5 text-xs sm:text-sm leading-relaxed text-slate-600">
                    Выберите адрес, отметив его галочкой. Он будет использоваться по умолчанию при
                    оформлении заказа.
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </Container>

      {/* Interactive Modal */}
      <AddressModal
        isOpen={isModalOpen}
        initialData={editingAddress}
        onClose={handleCloseModal}
        onSave={handleSaveAddress}
        isSubmitting={isSubmitting}
        errorMessage={errorMessage}
      />
    </main>
  );
};
