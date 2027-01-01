"use client";

import { guardNavigation, useUnsavedChanges } from "@/shared/lib/useUnsavedChanges";

import { useState } from "react";
import { createPortal } from "react-dom";
import { PhoneInput } from "@/shared/ui/phone-input";
import { Controller, useForm } from "react-hook-form";
import { X } from "lucide-react";
import { userApi, type UserMeResponse, type UserMeUpdateRequest } from "@/entities/user";
import { extractErrorMessage } from "@/shared/api";
import { useModalFocus } from "@/shared/lib/useModalFocus";
import { buildProfileUpdate, profilePhone, validProfilePhone, type ProfileFields } from "../model/profileEdit";

interface ProfileEditModalProps {
  user: UserMeResponse;
  onClose: () => void;
  onVerify: (update: UserMeUpdateRequest & { email: string }) => Promise<void>;
  onSaved: (user: UserMeResponse) => void;
}

const inputClass = "mt-1.5 h-12 w-full rounded-xl border border-slate-300 px-3 text-base font-normal text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20";

export const ProfileEditModal = ({ user, onClose, onSaved, onVerify }: ProfileEditModalProps) => {
  const [editing, setEditing] = useState("");
  const { control, register, handleSubmit, setError, formState: { errors: issues, isSubmitting, isDirty, isValid } } = useForm<ProfileFields>({
    mode: "onChange",
    defaultValues: { name: user.name, phone: profilePhone(user.phone), email: user.email ?? "" },
  });
  const errors = { ...issues, [editing]: undefined };
  const close = () => guardNavigation(onClose);
  const dialogRef = useModalFocus<HTMLDivElement>(true, close, !isSubmitting);
  const save = async (event?: React.FormEvent<HTMLFormElement>) => {
    if (isSubmitting) return false;
    let saved = false;
    await handleSubmit(async values => {
      const update = buildProfileUpdate(user, values);
      try {
        if (update.email) {
          await onVerify({ ...update, email: update.email });
          return;
        }
        if (Object.keys(update).length) onSaved(await userApi.updateMe(update));
        else onClose();
        saved = true;
      } catch (error) {
        setError("root", { message: extractErrorMessage(error, "Не удалось сохранить данные. Попробуйте ещё раз.") });
      }
    })(event);
    return saved;
  };
  useUnsavedChanges(isDirty, save);

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="profile-edit-title"
        className="max-h-[calc(100dvh-32px)] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-7">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 id="profile-edit-title" className="text-xl font-bold text-slate-900">Личные данные</h2>
          <button type="button" aria-label="Закрыть" onClick={close} disabled={isSubmitting}
            className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full text-slate-600 hover:bg-slate-100">
            <X size={20} />
          </button>
        </div>
        <form onSubmit={save} noValidate
          onFocus={event => setEditing(event.target instanceof HTMLInputElement ? event.target.name : "")}
          onBlur={() => setEditing("")}>
          <fieldset disabled={isSubmitting} className="min-w-0 space-y-4 text-sm font-semibold text-slate-800">
            <div>
              <label htmlFor="profile-name">Имя</label>
              <input id="profile-name" autoComplete="name" className={inputClass} required maxLength={100}
                aria-invalid={!!errors.name} aria-describedby={errors.name ? "profile-name-error" : undefined}
                {...register("name", { validate: value => (value.trim().length >= 2 && value.trim().length <= 100) || "Введите имя от 2 до 100 символов" })} />
              {errors.name && <p id="profile-name-error" role="alert" className="mt-2 text-xs text-rose-700">{errors.name.message}</p>}
            </div>
            <div>
              <label htmlFor="profile-phone">Телефон</label>
              <Controller
                control={control}
                name="phone"
                rules={{ validate: value => validProfilePhone(value, user.phone) || "Введите телефон в формате +7 (999) 123-45-67" }}
                render={({ field }) => (
                  <PhoneInput {...field} id="profile-phone" required className={inputClass}
                    aria-invalid={!!errors.phone} aria-describedby={errors.phone ? "profile-phone-error" : "profile-phone-hint"} />
                )}
              />
              {errors.phone && <p id="profile-phone-error" role="alert" className="mt-2 text-xs text-rose-700">{errors.phone.message}</p>}
              <p id="profile-phone-hint" className="mt-1.5 text-xs font-normal text-slate-600">
                Новый номер станет логином. Его нужно будет подтвердить.
              </p>
            </div>
            <div>
              <label htmlFor="profile-email">Электронная почта <span className="font-normal text-slate-600">(необязательно)</span></label>
              <input id="profile-email" autoComplete="email" type="email" maxLength={254} className={inputClass}
                aria-invalid={!!errors.email} aria-describedby={errors.email ? "profile-email-error" : undefined}
                {...register("email", { validate: value => !value.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) || "Проверьте адрес электронной почты" })} />
              {errors.email && <p id="profile-email-error" role="alert" className="mt-2 text-xs text-rose-700">{errors.email.message}</p>}
            </div>
            {errors.root && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{errors.root.message}</p>}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button type="button" onClick={close} className="h-11 cursor-pointer rounded-xl px-3 text-slate-600 hover:bg-slate-100">Отмена</button>
              <button disabled={!isDirty || !isValid} type="submit" className="bg-accent-primary text-accent-contrast h-11 cursor-pointer rounded-xl px-4 font-bold disabled:opacity-60">
                {isSubmitting ? "Сохраняем…" : "Сохранить"}
              </button>
            </div>
          </fieldset>
        </form>
      </div>
    </div>,
    document.body,
  );
};
