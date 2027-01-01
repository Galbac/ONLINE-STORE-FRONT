"use client";

import { apiClient, API_ENDPOINTS } from "@/shared/api";
import { profileApi } from "@/entities/profile";
import { useStoreBranch } from "@/entities/delivery";
import { useDynamicStoreInfo } from "@/entities/settings";
import { ConfirmAddressPoint, AddressInput, type Suggestion } from "@/features/address-search";
import { guardNavigation, useUnsavedChanges } from "@/shared/lib/useUnsavedChanges";

import { createPortal } from "react-dom";

import { type FormEvent, useId, useState } from "react";
import { useModalFocus } from "@/shared/lib/useModalFocus";
import { MapPin, X } from "lucide-react";
import type { Address } from "../types";

interface AddressModalProps {
  isOpen: boolean;
  initialData?: Address | null;
  onClose: () => void;
  onSave: (data: Omit<Address, "id">, id?: string) => Promise<boolean>;
  isSubmitting?: boolean;
  errorMessage?: string | null;
}

interface FormState {
  latitude: number | null;
  longitude: number | null;
  title: string;
  city: string;
  street: string;
  house: string;
  building: string;
  apartment: string;
  entrance: string;
  floor: string;
  intercom: string;
  comment: string;
  isDefault: boolean;
}

interface FormErrors {
  city?: string | undefined;
  street?: string | undefined;
  house?: string | undefined;
}



export function AddressModal(props: AddressModalProps) {
  const { city } = useDynamicStoreInfo();
  const branch = useStoreBranch(state => state.selectedStore);
  if (!props.isOpen || typeof document === "undefined") return null;
  return <AddressForm key={props.initialData?.id ?? "new"} {...props} city={branch?.city || city || ""} />;
}

const AddressForm = ({
  city,
  isOpen,
  initialData,
  onClose,
  onSave,
  isSubmitting = false,
  errorMessage = null,
}: AddressModalProps & { city: string }) => {
  const [defaultCity] = useState(city);
  const formId = useId();
  const close = () => guardNavigation(onClose);
  const dialogRef = useModalFocus<HTMLDivElement>(isOpen, close, !isSubmitting);
  const [formData, setFormData] = useState<FormState>({
    latitude: initialData?.latitude ?? null,
    longitude: initialData?.longitude ?? null,
    title: initialData?.title ?? "",
    city: initialData?.city || defaultCity,
    street: initialData?.street ?? "",
    house: initialData?.house ?? "",
    building: initialData?.building ?? "",
    apartment: initialData?.apartment ?? "",
    entrance: initialData?.entrance ?? "",
    floor: initialData?.floor ?? "",
    intercom: initialData?.intercom ?? "",
    comment: initialData?.comment ?? "",
    isDefault: initialData?.isDefault ?? false,
  });

  const [manual, setManual] = useState<Suggestion | null>(null);
  const [entranceNotice, setEntranceNotice] = useState("");
  const [photo, setPhoto] = useState<string | null | undefined>();
  const [photoError, setPhotoError] = useState("");
  const [reading, setReading] = useState(false);
  const [originalPhoto, setOriginalPhoto] = useState("");
  const moved = (["city", "street", "house", "building", "entrance"] as const)
    .some(key => formData[key].trim() !== (initialData?.[key] ?? ""));
  const hasOriginal = !!initialData?.hasPhoto && !moved;
  const saved = hasOriginal && photo === undefined;
  const preview = saved ? originalPhoto : photo;
  const viewPhoto = async () => {
    if (!initialData?.id || reading) return;
    setReading(true);
    setPhotoError("");
    try {
      const result = await profileApi.getEntrancePhoto(Number(initialData.id));
      setOriginalPhoto(result.jpeg);
    } catch {
      setPhotoError("Не удалось загрузить снимок. Попробуйте ещё раз.");
    } finally {
      setReading(false);
    }
  };
  const attach = async (file: File) => {
    setReading(true);
    setPhotoError("");
    try {
      if (file.size > 12 * 1024 * 1024) throw Error();
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error();
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const value = canvas.toDataURL("image/jpeg", 0.78).split(",")[1];
      if (!value || value.length > 1400000) throw Error();
      setPhoto(value);
    } catch {
      setPhotoError("Не удалось прикрепить снимок. Выберите фото до 12 МБ.");
    } finally {
      setReading(false);
    }
  };
  const unchanged = photo === undefined && (Object.keys(formData) as (keyof FormState)[]).every(key =>
    formData[key] === (initialData?.[key] ?? (key === "latitude" || key === "longitude" ? null : key === "isDefault" ? false : key === "city" ? defaultCity : "")));
  const [errors, setErrors] = useState<FormErrors>({});

  const selectAddress = ({ city, street, house, building, latitude, longitude }: Suggestion) => {
    setFormData(prev => ({ ...prev, city, street, house, building, latitude, longitude }));
    setErrors({});
  };

  const findEntrance = async () => {
    const { city, street, house, building, entrance } = formData;
    const data = { city, query: [street, house, building && "корп. " + building].filter(Boolean).join(" "),
      entrance, local_only: true };
    setEntranceNotice("");
    try {
      const result = await apiClient.post<typeof data, { items: Suggestion[] }>(API_ENDPOINTS.PROFILE.ADDRESS_SUGGEST, data);
      const match = result.items[0];
      if (match && match.latitude != null && match.longitude != null) {
        setFormData(prev => prev === formData ? { ...prev, latitude: match.latitude, longitude: match.longitude } : prev);
        setEntranceNotice("Точка подъезда найдена");
      } else setEntranceNotice("В справочнике нет этого подъезда. Точку можно выбрать на карте.");
    } catch {
      setEntranceNotice("Поиск недоступен. Точку можно выбрать на карте.");
    }
  };

  const validate = () => {
    const newErrors: FormErrors = {};
    if (!formData.city.trim()) newErrors.city = "Укажите город";
    if (!formData.street.trim()) {
      newErrors.street = "Укажите улицу";
    }
    if (!formData.house.trim()) {
      newErrors.house = "Укажите номер дома";
    }
    return newErrors;
  };

  const issues = validate();
  const complete = Object.keys(issues).length === 0;
  const handleSubmit = async (e?: FormEvent<HTMLFormElement>) => {
    e?.preventDefault();
    if (reading || isSubmitting) return false;
    if (!complete) {
      setErrors(issues);
      return false;
    }

    return onSave(
      {
        ...(photo !== undefined && { photo }),
        latitude: formData.latitude,
        longitude: formData.longitude,
        title: formData.title.trim() || undefined,
        city: formData.city.trim(),
        street: formData.street.trim(),
        house: formData.house.trim(),
        building: formData.building.trim() || undefined,
        apartment: formData.apartment.trim() || undefined,
        entrance: formData.entrance.trim() || undefined,
        floor: formData.floor.trim() || undefined,
        intercom: formData.intercom.trim() || undefined,
        comment: formData.comment.trim() || undefined,
        isDefault: formData.isDefault,
      },
      initialData?.id,
    );
  };

  useUnsavedChanges(isOpen && !unchanged, handleSubmit);

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="address-modal-title"
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-200"
    >
      <div
        className="bg-white rounded-t-3xl sm:rounded-2xl sm:max-w-lg w-full p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:p-7 shadow-2xl relative border border-slate-200/80 max-h-[calc(100dvh-24px)] overflow-y-auto overscroll-contain animate-in slide-in-from-bottom-4 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="size-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <MapPin size={20} />
            </div>
            <h2 id="address-modal-title" className="text-lg sm:text-xl font-bold text-slate-900">
              {initialData ? "Редактировать адрес" : "Новый адрес доставки"}
            </h2>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Закрыть"
            disabled={isSubmitting}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Form */}
        <form noValidate onSubmit={handleSubmit} onBlur={event => {
          const key = event.target.name as keyof FormErrors;
          if (issues[key]) setErrors(prev => ({ ...prev, [key]: issues[key] }));
        }} className="mt-5 space-y-4">
          {errorMessage ? <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{errorMessage}</p> : null}
          <label className="block text-xs font-semibold text-slate-700">
            Название адреса <span className="font-normal text-slate-500">(необязательно)</span>
            <input type="text" name="title" autoComplete="off" maxLength={100} placeholder="Дом, работа или дача"
              value={formData.title} onChange={event => setFormData({ ...formData, title: event.target.value })}
              className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-base font-normal text-slate-900 outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 sm:text-sm" />
          </label>
          <AddressInput label="Город" name="city" value={formData.city} placeholder="Введите город"
            invalid={!!errors.city}
            onChange={city => { setFormData({ ...formData, city, latitude: null, longitude: null }); setErrors(prev => ({ ...prev, city: undefined })); }}
            onSelect={item => { setFormData({ ...formData, city: item.city, latitude: null, longitude: null }); setErrors(prev => ({ ...prev, city: undefined })); }} />
          {errors.city && <span role="alert" className="block text-xs text-rose-500">{errors.city}</span>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <AddressInput label="Улица" name="street" city={formData.city} value={formData.street}
                placeholder="Улица или улица и дом" invalid={!!errors.street} onSelect={selectAddress}
                onChange={street => {
                  setFormData({ ...formData, street, latitude: null, longitude: null });
                  setErrors(prev => ({ ...prev, street: undefined }));
                }} />
              {errors.street && <span role="alert" className="mt-1 block text-xs text-rose-500">{errors.street}</span>}
            </div>
            <div>
              <AddressInput label="Дом" name="house" entrance={formData.entrance} city={formData.city} street={formData.street}
                value={formData.house} placeholder="12" invalid={!!errors.house} onSelect={selectAddress}
                onChange={house => {
                  setFormData({ ...formData, house, latitude: null, longitude: null });
                  setErrors(prev => ({ ...prev, house: undefined }));
                }} />
              {errors.house && (
                <span id={`${formId}-house-error`} role="alert" className="mt-1 block text-xs text-rose-500">{errors.house}</span>
              )}
            </div>
          </div>

          <div>
            <label htmlFor={`${formId}-building`} className="block text-xs font-semibold text-slate-700 mb-1.5">
              Корпус
            </label>
            <input
              type="text"
              id={`${formId}-building`}
              value={formData.building}
              maxLength={50}
              onChange={(e) => setFormData({ ...formData, building: e.target.value, latitude: null, longitude: null })}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 bg-white focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 transition-all outline-hidden"
              placeholder="Корпус или строение"
            />
          </div>

          {formData.latitude != null && formData.longitude != null &&
            <p className="text-xs font-semibold text-emerald-700">Точка доставки выбрана</p>}
          {/* Apartment, Entrance, Floor, Intercom */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor={`${formId}-apartment`} className="block text-xs font-semibold text-slate-700 mb-1.5">
                Квартира
              </label>
              <input
                type="text"
                id={`${formId}-apartment`}
              value={formData.apartment}
                onChange={(e) => setFormData({ ...formData, apartment: e.target.value })}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 bg-white focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 transition-all outline-hidden"
                placeholder="кв. 42"
              />
            </div>
            <div>
              <label htmlFor={`${formId}-entrance`} className="block text-xs font-semibold text-slate-700 mb-1.5">
                Подъезд
              </label>
              <input
                type="text"
                id={`${formId}-entrance`}
              value={formData.entrance}
                onChange={(e) => {
                  setEntranceNotice("");
                  setFormData({ ...formData, entrance: e.target.value, ...(formData.entrance && { latitude: null, longitude: null }) });
                }}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 bg-white focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 transition-all outline-hidden"
                placeholder="1"
              />
            </div>
            <div>
              <label htmlFor={`${formId}-floor`} className="block text-xs font-semibold text-slate-700 mb-1.5">
                Этаж
              </label>
              <input
                type="text"
                id={`${formId}-floor`}
              value={formData.floor}
                onChange={(e) => setFormData({ ...formData, floor: e.target.value })}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 bg-white focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 transition-all outline-hidden"
                placeholder="4"
              />
            </div>
            <div>
              <label htmlFor={`${formId}-intercom`} className="block text-xs font-semibold text-slate-700 mb-1.5">
                Домофон
              </label>
              <input
                type="text"
                id={`${formId}-intercom`}
              value={formData.intercom}
                onChange={(e) => setFormData({ ...formData, intercom: e.target.value })}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 bg-white focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 transition-all outline-hidden"
                placeholder="42#"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-sm font-semibold text-emerald-800">
            <button type="button" className="rounded-xl bg-emerald-50 p-3"
              onClick={() => setManual({ ...formData, map_center: formData.latitude != null && formData.longitude != null
                ? [formData.latitude, formData.longitude] : null })}>
              {formData.latitude != null ? "Уточнить точку" : "Указать точку на карте"}</button>
            {formData.entrance.trim() && formData.house && formData.street && formData.city &&
              <button type="button" className="rounded-xl bg-emerald-50 p-3" onClick={() => void findEntrance()}>Найти подъезд</button>}
            {entranceNotice && <span role="status">{entranceNotice}</span>}
          </div>
          <div className="space-y-2 text-sm">
            {preview ? (
              <div role="img" aria-label="Фото подъезда" className="h-48 rounded-2xl bg-slate-50 bg-contain bg-center bg-no-repeat"
                style={{ backgroundImage: `url("data:image/jpeg;base64,${preview}")` }} />
            ) : initialData?.hasPhoto && moved ? (
              <p role="status" className="text-slate-600">Прежнее фото подъезда удалится при сохранении нового адреса.</p>
            ) : hasOriginal && photo === null ? (
              <p role="status" className="text-slate-600">Фото удалится после сохранения.</p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2 font-semibold text-emerald-800">
              {saved && !originalPhoto &&
                <button type="button" disabled={reading || isSubmitting} className="rounded-xl bg-emerald-50 p-3" onClick={() => void viewPhoto()}>
                  Показать фото
                </button>}
              <label className="cursor-pointer rounded-xl bg-emerald-50 p-3 focus-within:ring-2 focus-within:ring-emerald-600">
                {reading ? "Подготовка…" : (saved || photo) ? "Заменить фото" : "Фото подъезда"}
                <input type="file" className="sr-only" accept="image/*" disabled={reading || isSubmitting}
                  onChange={event => {
                    const file = event.target.files?.[0];
                    if (file) void attach(file);
                    event.target.value = "";
                  }} />
              </label>
              {(saved || photo) ? (
                <button type="button" disabled={reading || isSubmitting} className="min-h-11 px-2 text-rose-700"
                  onClick={() => { setPhotoError(""); setPhoto(initialData?.hasPhoto ? null : undefined); }}>Удалить фото</button>
              ) : hasOriginal ? (
                <button type="button" disabled={reading || isSubmitting} className="min-h-11 px-2"
                  onClick={() => { setPhotoError(""); setPhoto(undefined); }}>Вернуть фото</button>
              ) : null}
            </div>
            {photoError && <span className="text-rose-700" role="alert">{photoError}</span>}
          </div>
          {manual && createPortal(<ConfirmAddressPoint item={manual} onCancel={() => setManual(null)}
            onConfirm={point => { selectAddress(point); setManual(null); }} />, document.body)}
          {/* Comment */}
          <div>
            <label htmlFor={`${formId}-comment`} className="block text-xs font-semibold text-slate-700 mb-1.5">
              Комментарий для курьера
            </label>
            <textarea
              rows={2}
              id={`${formId}-comment`}
              value={formData.comment}
              onChange={(e) => setFormData({ ...formData, comment: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 bg-white focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 transition-all outline-hidden resize-none"
              placeholder="Ориентир, код от калитки или пожелание по доставке"
            />
          </div>

          {/* isDefault checkbox */}
          <div className="pt-2">
            <label className="flex items-center gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                disabled={initialData?.isDefault}
                checked={formData.isDefault}
                onChange={(e) => setFormData({ ...formData, isDefault: e.target.checked })}
                className="size-4.5 rounded-md border-slate-300 text-emerald-600 accent-emerald-600 focus:ring-emerald-500 cursor-pointer"
              />
              <span className="text-xs sm:text-sm font-medium text-slate-800">
                {initialData?.isDefault ? "Основной адрес доставки" : "Сделать основным адресом доставки"}
              </span>
            </label>
          </div>

          {/* Actions */}
          <div className="pt-4 flex flex-wrap-reverse items-center justify-end gap-3 border-t border-slate-100">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={close}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={reading || isSubmitting || !complete || (!!initialData && unchanged)}
              className="flex-1 sm:flex-none px-3 sm:px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium shadow-xs transition-all active:scale-[0.98] cursor-pointer disabled:opacity-70 disabled:cursor-wait"
            >
              {isSubmitting
                ? "Сохранение..."
                : initialData
                  ? "Сохранить изменения"
                  : "Добавить адрес"}
            </button>
          </div>
        </form>
      </div>
    </div>
  , document.body);
};
