"use client";

import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MapPin, Plus, X } from "lucide-react";
import { profileApi, type AddressResponse } from "@/entities/profile";
import { extractErrorMessage } from "@/shared/api";
import { cn } from "@/shared/config";
import { useModalFocus } from "@/shared/lib/useModalFocus";
import { confirmAction } from "@/shared/ui/action-dialog";
import { withSavedAddress, withoutAddress } from "../addressBook";
import { addressPayload } from "../addressPayload";
import type { Address } from "../types";
import { AddressCard } from "./AddressCard";
import { AddressModal } from "./AddressModal";

interface Props {
  mode: "list" | "add";
  initialItems?: AddressResponse[];
  addressCount?: number;
  selectedId?: number | null;
  onSelect?: (id: number) => void;
  onChange: (items: AddressResponse[], createdId?: number) => void;
  onClose: () => void;
}

const mapResponseToAddress = (item: AddressResponse): Address => ({
  id: String(item.id),
  hasPhoto: !!item.has_photo,
  title: item.title ?? undefined,
  city: item.city,
  street: item.street,
  latitude: item.latitude ?? null,
  longitude: item.longitude ?? null,
  house: item.house,
  building: item.building ?? undefined,
  apartment: item.apartment ?? undefined,
  entrance: item.entrance ?? undefined,
  floor: item.floor ?? undefined,
  intercom: item.intercom ?? undefined,
  comment: item.comment ?? undefined,
  isDefault: item.is_default,
});

export function AddressBook({
  mode,
  initialItems,
  addressCount,
  selectedId,
  onSelect,
  onChange,
  onClose,
}: Props) {
  const [loadedItems, setLoadedItems] = useState<AddressResponse[]>();
  const items = initialItems ?? loadedItems;
  const visibleRows = Math.min(3, Math.max(1, addressCount ?? 1));
  const [editor, setEditor] = useState<Address | "new" | null>(mode === "add" ? "new" : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useLiveReload("addresses", () => setAttempt(n => n + 1));
  const dialogRef = useModalFocus<HTMLDivElement>(!editor, onClose, !busy);

  useEffect(() => {
    if (initialItems || mode === "add") return;
    let active = true;
    profileApi
      .getAllAddresses()
      .then((result) => {
        if (active) setLoadedItems(result);
      })
      .catch((reason) => {
        if (active) setError(extractErrorMessage(reason, "Не удалось загрузить адреса."));
      });
    return () => {
      active = false;
    };
  }, [initialItems, mode, attempt]);

  const openEditor = (value: Address | "new" | null) => {
    setError(null);
    setEditor(value);
  };

  const mutate = async (action: () => Promise<void>) => {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (reason) {
      setError(extractErrorMessage(reason, "Не удалось изменить адреса. Попробуйте ещё раз."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const publish = (next: AddressResponse[], createdId?: number) => {
    if (!initialItems) setLoadedItems(next);
    onChange(next, createdId);
  };

  const remove = async (address: AddressResponse) => {
    if (!items || !(await confirmAction("Удалить сохранённый адрес доставки?"))) return;
    await mutate(async () => {
      await profileApi.deleteAddress(address.id);
      publish(withoutAddress(items, address));
    });
  };

  if (editor) {
    const closeEditor = () => (mode === "add" ? onClose() : openEditor(null));
    return (
      <AddressModal
        isOpen
        initialData={editor === "new" ? null : editor}
        isSubmitting={busy}
        errorMessage={error}
        onClose={closeEditor}
        onSave={(data, id) =>
          mutate(async () => {
            const current = items ?? (await profileApi.getAllAddresses());
            const payload = addressPayload(data);
            const saved = id
              ? await profileApi.updateAddress(Number(id), payload)
              : await profileApi.createAddress(payload);
            publish(withSavedAddress(current, saved), id ? undefined : saved.id);
            closeEditor();
          })
        }
      />
    );
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="address-book-title"
      ref={dialogRef}
      className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/50 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={(event) => {
        if (!busy && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          "flex max-h-[90dvh] w-full flex-col rounded-t-3xl bg-white shadow-2xl sm:max-w-xl sm:rounded-2xl",
          addressCount !== undefined && ["h-[22rem]", "h-[31rem]", "h-[40rem]"][visibleRows - 1],
        )}
      >
        <header className="flex shrink-0 items-center justify-between border-b border-slate-100 p-4 sm:px-6">
          <h2
            id="address-book-title"
            className="flex items-center gap-2 text-lg font-bold text-slate-900"
          >
            <MapPin size={20} className="text-emerald-700" /> Мои адреса
          </h2>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
            disabled={busy}
            className="grid size-10 cursor-pointer place-items-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X size={20} />
          </button>
        </header>
        <div
          className="min-h-0 grow space-y-3 overflow-y-auto overscroll-contain p-4 sm:p-6"
          aria-busy={busy || (!items && !error)}
        >
          {error && (
            <div role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
              {error}
              {!items && (
                <button
                  type="button"
                  className="ml-2 font-semibold underline"
                  onClick={() => {
                    setError(null);
                    setAttempt((value) => value + 1);
                  }}
                >
                  Повторить
                </button>
              )}
            </div>
          )}
          {!items && !error && (
            <div role="status" className="space-y-3">
              <span className="sr-only">Загружаем адреса…</span>
              {Array.from({ length: visibleRows }, (_, index) => (
                <div
                  key={index}
                  aria-hidden="true"
                  className="space-y-3 rounded-2xl border border-slate-200 p-4 motion-safe:animate-pulse"
                >
                  <div className="h-4 w-2/3 rounded bg-slate-200" />
                  <div className="h-3 w-1/2 rounded bg-slate-100" />
                  <div className="h-8 w-3/4 rounded bg-slate-100" />
                </div>
              ))}
            </div>
          )}
          {items?.length === 0 && (
            <p className="text-sm text-slate-600">У вас пока нет сохранённых адресов.</p>
          )}
          {items?.map((address) => (
            <AddressCard
              key={address.id}
              address={address}
              busy={busy}
              selected={selectedId === address.id}
              onSelect={
                onSelect
                  ? () => {
                      onSelect(address.id);
                      onClose();
                    }
                  : undefined
              }
              onEdit={() => openEditor(mapResponseToAddress(address))}
              onDelete={() => void remove(address)}
              onDefault={() =>
                void mutate(async () => {
                  const saved = await profileApi.updateAddress(address.id, { is_default: true });
                  publish(withSavedAddress(items, saved));
                })
              }
            />
          ))}
        </div>
        <div className="shrink-0 border-t border-slate-100 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6 sm:pb-5">
          <button
            type="button"
            disabled={!items || busy}
            onClick={() => openEditor("new")}
            className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-700 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
          >
            <Plus size={18} /> Добавить адрес
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
