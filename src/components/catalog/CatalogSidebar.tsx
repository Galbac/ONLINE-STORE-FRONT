"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  Apple,
  Beef,
  ChevronDown,
  Cookie,
  Fish,
  Leaf,
  Milk,
  ShoppingBag,
  Wheat,
} from "lucide-react";
import { CategoryThumbnail, type CategoryShortResponse } from "@/entities/category";
import { buildCatalogHref, type CatalogUrlParams } from "@/widgets/catalog/lib/catalogUrl";
import { DietaryFilter } from "@/widgets/catalog/ui/DietaryFilter";
import { ProductTypeFilter } from "@/widgets/catalog/ui/ProductTypeFilter";
import { CatalogPriceFilter } from "@/widgets/catalog/ui/CatalogPriceFilter";

const desktopQuery = "(min-width: 64rem)";

function subscribeDesktop(notify: () => void) {
  const desktop = window.matchMedia(desktopQuery);
  desktop.addEventListener("change", notify);
  return () => desktop.removeEventListener("change", notify);
}

const isDesktop = () => window.matchMedia(desktopQuery).matches;

export interface CatalogSidebarProps {
  desktopOnly?: boolean;
  categories: CategoryShortResponse[];
  allCategoriesTotal?: number;
  initialCategoriesOpen?: boolean;
  currentCategoryId?: number | undefined;
  currentParams: CatalogUrlParams;
  hasDiscount: boolean;
  hasDiscountAvailable?: boolean | undefined;
  hasHalalAvailable?: boolean | undefined;
  discountCount?: number | undefined;
  halalCount?: number | undefined;
  inStock?: boolean | undefined;
  isHalal?: boolean | undefined;
  minPrice?: string | undefined;
  maxPrice?: string | undefined;
  sliderMax: number;
}

export const CatalogSidebar = ({
  desktopOnly = false,
  categories,
  allCategoriesTotal,
  initialCategoriesOpen = true,
  currentCategoryId,
  currentParams,
  hasDiscount,
  hasDiscountAvailable,
  hasHalalAvailable,
  discountCount,
  halalCount,
  isHalal,
  maxPrice,
  minPrice,
  sliderMax,
}: CatalogSidebarProps) => {
  const [isCategoriesOpen, setIsCategoriesOpen] = useState(initialCategoriesOpen);

  const desktop = useSyncExternalStore(subscribeDesktop, isDesktop, () => true);
  if (desktopOnly && !desktop) return null;

  const halalActive = Boolean(isHalal || currentParams.tag === "halal");

  // Показывать переключатель скидок только когда реально есть товары со скидкой (или фильтр уже активен)
  const showDiscountToggle = hasDiscountAvailable !== undefined ? (hasDiscountAvailable || hasDiscount) : true;

  // Показывать переключатель халяль только когда реально есть товары халяль в этой категории (или фильтр уже активен)
  const showHalalToggle = hasHalalAvailable !== undefined ? (hasHalalAvailable || halalActive) : true;

  const showParamsSection = showDiscountToggle || showHalalToggle;

  return (
    <aside className="w-full space-y-4">
      {/* 1. Аккордеон категорий со счетчиками */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
        <button
          type="button"
          onClick={() => setIsCategoriesOpen(!isCategoriesOpen)}
          className="flex w-full items-center justify-between text-sm font-bold text-slate-900 cursor-pointer"
        >
          <span>Категории товаров</span>
          <ChevronDown
            size={18}
            className={`text-slate-400 transition-transform duration-200 ${
              isCategoriesOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        {isCategoriesOpen && (
          <ul className="mt-3.5 space-y-1 max-h-[380px] overflow-y-auto pr-1 text-xs">
            <li>
              <Link
                href={buildCatalogHref({
                  ...currentParams,
                  category_id: undefined,
                  page: undefined,
                })}
                className={`flex items-center justify-between rounded-xl px-2.5 py-2 font-medium transition ${
                  !currentCategoryId
                    ? "bg-emerald-50 text-emerald-800 font-bold"
                    : "text-slate-700 hover:bg-slate-50 hover:text-emerald-700"
                }`}
              >
                <span>Все категории</span>
                <span className="text-slate-400">
                  {allCategoriesTotal ?? categories.reduce((acc, c) => acc + (c.products_count ?? 0), 0)}
                </span>
              </Link>
            </li>
            {categories.map((cat) => {
              const Icon = getCategoryIcon(cat.name);
              const isActive = currentCategoryId === cat.id;

              return (
                <li key={cat.id}>
                  <Link
                    href={buildCatalogHref({
                      ...currentParams,
                      category_id: String(cat.id),
                      page: undefined,
                    })}
                    className={`flex items-center justify-between rounded-xl px-2.5 py-2 font-medium transition ${
                      isActive
                        ? "bg-emerald-50 text-emerald-800 font-bold"
                        : "text-slate-700 hover:bg-slate-50 hover:text-emerald-700"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="grid size-6 shrink-0 place-items-center overflow-hidden rounded-md">
                        <CategoryThumbnail src={cat.image_url} size={24}>
                          <Icon size={16} className={isActive ? "text-emerald-700" : "text-slate-400"} />
                        </CategoryThumbnail>
                      </span>
                      <span className="truncate">{cat.name}</span>
                    </span>
                    <span className="text-slate-400 shrink-0 font-mono text-[11px]">
                      {cat.products_count ?? 0}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* 2. Компактный блок диапазона цен */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
        <h2 className="mb-3.5 text-sm font-bold text-slate-900">Цена, ₽</h2>
        <CatalogPriceFilter
          currentParams={currentParams}
          maxPrice={maxPrice}
          minPrice={minPrice}
          sliderMax={sliderMax}
        />
      </div>

      {/* 3. Быстрые переключатели: «Товары со скидкой», «Халяль» — отображаются динамически, когда реально есть такие товары */}
      {showParamsSection && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs space-y-4">
          <h2 className="text-sm font-bold text-slate-900">Параметры</h2>

          {/* Товары со скидкой */}
          {showDiscountToggle && (
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="block text-xs font-bold text-slate-800">
                  🔥 Товары со скидкой {discountCount !== undefined && discountCount > 0 ? `(${discountCount})` : ""}
                </span>
                <span className="text-[11px] text-slate-400">Только акции %</span>
              </div>
              <Link scroll={false}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                  hasDiscount ? "bg-emerald-600" : "bg-slate-200"
                }`}
                href={buildCatalogHref({
                  ...currentParams,
                  has_discount: hasDiscount ? undefined : "true",
                  page: undefined,
                })}
                aria-label="Фильтр: товары со скидкой"
              >
                <span
                  className={`absolute top-0.5 grid size-5 place-items-center rounded-full bg-white shadow-xs transition-transform ${
                    hasDiscount ? "right-0.5" : "left-0.5"
                  }`}
                />
              </Link>
            </div>
          )}

          {/* Халяль */}
          {showHalalToggle && (
            <div className={`flex items-center justify-between gap-3 ${showDiscountToggle ? "pt-3 border-t border-slate-100" : ""}`}>
              <div>
                <span className="block text-xs font-bold text-slate-800">
                  🥩 Халяль {halalCount !== undefined && halalCount > 0 ? `(${halalCount})` : ""}
                </span>
                <span className="text-[11px] text-slate-400">Сертифицированное мясо</span>
              </div>
              <Link scroll={false}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                  halalActive ? "bg-emerald-600" : "bg-slate-200"
                }`}
                href={buildCatalogHref({
                  ...currentParams,
                  tag: halalActive ? undefined : "halal",
                  page: undefined,
                })}
                aria-label="Фильтр: халяль"
              >
                <span
                  className={`absolute top-0.5 grid size-5 place-items-center rounded-full bg-white shadow-xs transition-transform ${
                    halalActive ? "right-0.5" : "left-0.5"
                  }`}
                />
              </Link>
            </div>
          )}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Тип товара</h2>
        <ProductTypeFilter
          currentType={currentParams.product_type}
          buildHref={product_type => buildCatalogHref({ ...currentParams, product_type, page: undefined })}
        />
      </section>
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Диета и состав</h2>
        <DietaryFilter
          currentTag={currentParams.tag}
          hasHalal={false}
          buildHref={tag => buildCatalogHref({ ...currentParams, tag, page: undefined })}
        />
      </section>
    </aside>
  );
};

function getCategoryIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.includes("мясо") || lower.includes("птиц") || lower.includes("колбас")) return Beef;
  if (lower.includes("рыб") || lower.includes("морепродукт")) return Fish;
  if (lower.includes("овощ") || lower.includes("зелен")) return Leaf;
  if (lower.includes("фрукт") || lower.includes("ягод")) return Apple;
  if (lower.includes("молок") || lower.includes("сыр") || lower.includes("творог")) return Milk;
  if (lower.includes("хлеб") || lower.includes("выпечк") || lower.includes("круп")) return Wheat;
  if (lower.includes("слад") || lower.includes("конфет")) return Cookie;
  return ShoppingBag;
}
