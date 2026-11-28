"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, CheckCircle2, Clock, MapPin, Store, Truck } from "lucide-react";
import { ROUTES } from "@/shared/config";
import { useDynamicStoreInfo } from "@/entities/settings";
import { useStoreBranch } from "@/entities/delivery";
import { toPriceFormat } from "@/shared/lib/format";

export interface DeliveryWidgetsProps {
  deliveryTitle?: string | undefined;
  deliveryDescription?: string | null | undefined;
  deliveryPrice?: string | null | undefined;
  freeFromAmount?: string | null | undefined;
  pickupTitle?: string | undefined;
  pickupDescription?: string | null | undefined;
  currentCartAmount?: number | undefined;
  deliveryEnabled?: boolean | null;
  pickupEnabled?: boolean | null;
  pickupPrice?: string | null;
  minOrderAmount?: string | null;
}

export const DeliveryWidgets = ({
  deliveryTitle = "Курьерская доставка",
  deliveryDescription = "Привезем свежие продукты прямо к вашей двери с соблюдением температурного режима.",
  deliveryPrice = null,
  freeFromAmount = null,
  pickupTitle = "Быстрый самовывоз",
  pickupDescription = "Соберем ваш заказ заранее. Забирайте без очередей в удобное время.",
  currentCartAmount = 0,
  deliveryEnabled = null,
  pickupEnabled = null,
  pickupPrice = null,
  minOrderAmount = null,
}: DeliveryWidgetsProps) => {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const { address: defaultAddress, settings } = useDynamicStoreInfo();
  const selectedStore = useStoreBranch((state) => state.selectedStore);
  const address = selectedStore
    ? [selectedStore.city, selectedStore.address].filter(Boolean).join(", ")
    : defaultAddress;
  const parsedThreshold = freeFromAmount != null ? Number(freeFromAmount) : null;
  const targetFreeAmount = parsedThreshold !== null && Number.isFinite(parsedThreshold) && parsedThreshold >= 0 ? parsedThreshold : null;
  const currentTotal = currentCartAmount || 0;
  const amountToFree = targetFreeAmount === null ? null : Math.max(0, targetFreeAmount - currentTotal);
  const progressPercent = targetFreeAmount === null || targetFreeAmount === 0 ? 100 : Math.min(100, Math.max(0, Math.round((currentTotal / targetFreeAmount) * 100)));
  const workingHours = settings?.working_hours;
  const pickupWorkingHours = selectedStore?.working_hours || workingHours;
  const deliveryStatus = deliveryEnabled === true ? "По выбранному интервалу" : deliveryEnabled === false ? "Временно недоступна" : "Условия уточняются";
  const pickupStatus = pickupEnabled === true ? "По выбранному интервалу" : pickupEnabled === false ? "Временно недоступен" : "Условия уточняются";
  const pickupCost = pickupEnabled === false ? "Самовывоз сейчас недоступен"
    : pickupEnabled === null || pickupPrice === null ? "Стоимость и условия уточняются"
    : Number(pickupPrice) === 0 ? "Самовывоз бесплатно" : `Стоимость самовывоза ${toPriceFormat(pickupPrice)}`;

  return (
    <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
      {/* 1. Карточка курьерской доставки */}
      <div className="flex flex-col justify-between rounded-3xl border border-emerald-100/80 bg-gradient-to-br from-emerald-50/70 via-teal-50/30 to-white p-6 sm:p-8 shadow-sm transition-all hover:shadow-md">
        <div>
          <div className="flex items-center justify-between gap-4">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md shadow-emerald-700/20">
              <Truck size={24} />
            </span>
            <span className="inline-flex max-w-[70%] items-center gap-1.5 rounded-full border border-emerald-300/40 bg-white/80 px-3 py-1 text-xs font-bold text-emerald-800 backdrop-blur-xs shadow-2xs">
              <Clock size={13} className="text-emerald-600" />
              {deliveryStatus}
            </span>
          </div>

          <h3 className="mt-5 text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            {deliveryTitle}
          </h3>
          <p className="mt-2 text-xs sm:text-sm leading-relaxed text-slate-600">
            {deliveryDescription}
          </p>

          {deliveryEnabled === true ? <div className="mt-5 grid grid-cols-1 gap-2 text-xs font-semibold sm:grid-cols-2">
            <div className="flex items-center gap-2 rounded-xl bg-white/90 p-3 text-slate-800 shadow-2xs">
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              <span>{deliveryPrice != null ? `Базовая стоимость ${toPriceFormat(deliveryPrice)}` : "Стоимость уточним при оформлении"}</span>
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-white/90 p-3 text-slate-800 shadow-2xs">
              <Clock size={16} className="text-emerald-600 shrink-0" />
              <span>{workingHours || "Режим работы уточняется"}</span>
            </div>
          </div> : null}
          {deliveryEnabled === true ? <p className="mt-3 text-xs text-slate-600">Точная стоимость зависит от адреса и рассчитывается при оформлении.</p> : null}
        </div>

        {/* Прогресс-бар бесплатной доставки */}
        {deliveryEnabled === true && targetFreeAmount !== null && amountToFree !== null ? <div className="mt-6 rounded-2xl border border-emerald-200/60 bg-white/90 p-4 shadow-2xs backdrop-blur-xs">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-800">
              {amountToFree > 0
                ? `До общего порога бесплатной доставки ещё ${toPriceFormat(amountToFree)}`
                : "Общий порог бесплатной доставки достигнут"}
            </span>
            <span className="text-emerald-700">{progressPercent}%</span>
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-emerald-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all duration-500"
              style={{ width: `${progressPercent}%` }}
              role="progressbar"
              aria-label="Прогресс к бесплатной доставке"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
            />
          </div>
          <p className="mt-2 text-[11px] text-slate-400">
            {targetFreeAmount === 0 ? "Бесплатно по общему тарифу" : `Общий порог: ${toPriceFormat(targetFreeAmount)}`}
          </p>
        </div> : null}
        {deliveryEnabled === null ? <button
          type="button"
          disabled={isRefreshing}
          aria-busy={isRefreshing}
          onClick={() => { setIsRefreshing(true); window.location.reload(); }}
          className="mt-6 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm font-semibold text-emerald-800 disabled:opacity-60"
        >{isRefreshing ? "Обновляем условия…" : "Повторить загрузку условий"}</button> : null}
      </div>

      {/* 2. Карточка самовывоза */}
      <div className="flex flex-col justify-between rounded-3xl border border-slate-200/80 bg-gradient-to-br from-slate-50 via-slate-50/50 to-white p-6 sm:p-8 shadow-sm transition-all hover:shadow-md">
        <div>
          <div className="flex items-center justify-between gap-4">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-md">
              <Store size={24} />
            </span>
            <span className="inline-flex max-w-[70%] items-center gap-1.5 rounded-full bg-emerald-100/90 px-3 py-1 text-xs font-bold text-emerald-800">
              {pickupStatus}
            </span>
          </div>

          <h3 className="mt-5 text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            {pickupTitle}
          </h3>
          <p className="mt-2 text-xs sm:text-sm leading-relaxed text-slate-600">
            {pickupDescription}
          </p>

          <div className="mt-5 space-y-2.5 text-xs">
            <div className="flex items-center gap-2.5 rounded-xl bg-white p-3 font-semibold text-slate-800 shadow-2xs border border-slate-100">
              <MapPin size={16} className="text-emerald-600 shrink-0" />
              <span>{address}</span>
            </div>
            {pickupWorkingHours ? <div className="flex items-center gap-2.5 rounded-xl border border-slate-100 bg-white p-3 font-semibold text-slate-800 shadow-2xs">
              <Clock size={16} className="shrink-0 text-emerald-600" />
              <span>{pickupWorkingHours}</span>
            </div> : null}
            <div className="flex items-center gap-2.5 rounded-xl bg-white p-3 font-semibold text-slate-800 shadow-2xs border border-slate-100">
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              <span>{pickupCost}</span>
            </div>
          </div>
          {pickupEnabled === true && minOrderAmount != null && Number(minOrderAmount) > 0 ? (
            <p className="mt-3 text-xs text-slate-600">Минимальная сумма заказа {toPriceFormat(minOrderAmount)}</p>
          ) : null}
        </div>

        <div className="mt-6 pt-2">
          {pickupEnabled === true ? <Link
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 text-xs sm:text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-slate-800 hover:shadow-md active:scale-[0.98]"
            href={ROUTES.CHECKOUT}
          >
            Выбрать пункт самовывоза
            <ArrowRight size={16} />
          </Link> : <p className="text-sm text-slate-600">{pickupEnabled === false ? "Выберите другой способ получения заказа" : "Уточните условия самовывоза позже"}</p>}
        </div>
      </div>
    </section>
  );
};
