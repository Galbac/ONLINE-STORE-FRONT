import { cookies } from "next/headers";
import Link from "next/link";
import {
  Apple,
  ArrowRight,
  Beef,
  Coffee,
  Cookie,
  Leaf,
  Milk,
  Percent,
  ShoppingBag,
  Sparkles,
  Wheat,
} from "lucide-react";
import { BenefitsSection } from "@/components/home/BenefitsSection";
import { DeliveryWidgets } from "@/components/home/DeliveryWidgets";
import { BannerImage } from "@/entities/banner";
import { cartApi, emptyCartResponse } from "@/entities/cart";
import { categoryApi, CategoryThumbnail, type CategoryShortResponse } from "@/entities/category";
import { deliveryApi } from "@/entities/delivery";
import { discountApi, type DiscountShortResponse } from "@/entities/discount";
import { emptyFavoritesResponse, favoriteApi } from "@/entities/favorite";
import { orderApi } from "@/entities/order";
import { productApi, type ProductShortResponse } from "@/entities/product";
import { CatalogCartButton, CatalogFavoriteButton } from "@/features/catalog-product-actions";
import { apiClient, fallbackOnUnauthorized } from "@/shared/api";
import { ROUTES, STORE_SEO_NAME } from "@/shared/config";
import { Container, ProductCard, Section } from "@/shared/ui";
import { Footer } from "@/widgets/footer";
import { QuickRepeatOrderBanner } from "./QuickRepeatOrderBanner";

export const HomePage = async () => {
  const accessToken = await getAccessToken();
  const storeId = await getSelectedStoreId();

  const [
    categoryTree,
    categories,
    popularProducts,
    discountedProducts,
    newProducts,
    discounts,
    delivery,
    cart,
    favorites,
    banners,
    recentOrders,
  ] = await Promise.all([
    categoryApi.getTree(storeId).catch(() => ({ items: [] })),
    categoryApi.getList(storeId).catch(() => ({ items: [], total: 0, limit: 100, offset: 0 })),
    productApi.getPopular(storeId).catch(() => ({ items: [] })),
    discountApi
      .getProducts(storeId !== undefined ? { store_id: storeId } : {})
      .catch(() => ({ items: [] })),
    productApi.getNew(storeId).catch(() => ({ items: [] })),
    discountApi.getActive().catch(() => ({ items: [] })),
    deliveryApi.getOptions().catch(() => null),
    fallbackOnUnauthorized(accessToken, (token) => cartApi.get(token, storeId), emptyCartResponse).catch(
      () => emptyCartResponse,
    ),
    fallbackOnUnauthorized(
      accessToken,
      (token) => favoriteApi.getList({ page: 1, limit: 100 }, token, storeId),
      emptyFavoritesResponse,
    ).catch(() => emptyFavoritesResponse),
    apiClient.get<{ items: BannerItem[] }>("/api/banners", { store_id: storeId }).catch(() => ({ items: [] })),
    accessToken ? orderApi.getMyOrders({ page: 1, limit: 1 }, accessToken).catch(() => null) : Promise.resolve(null),
  ]);

  const visibleCategories: CategoryShortResponse[] =
    categories?.items && categories.items.length > 0
      ? categories.items
      : (categoryTree?.items ?? []);
  const cartProductIds = new Set((cart?.items ?? []).map((item) => item.product_id));
  const favoriteProductIds = new Set((favorites?.items ?? []).map((product) => product.id));

  return (
    <>
      <main className="space-y-8 pb-20 md:space-y-12 md:pb-8">
        <h1 className="sr-only md:hidden">Магазин «{STORE_SEO_NAME}»</h1>
        <Container className="hidden pt-6 md:block">
          <Hero
            totalProducts={(categories?.items ?? []).reduce(
              (acc, cat) => acc + (cat.products_count ?? 0),
              0,
            )}
          />
        </Container>

        {/* Блок 3 ключевых преимуществ сразу под Hero-баннером */}
        <Container className="hidden pt-2 sm:pt-4 md:block">
          <BenefitsSection />
        </Container>

        <Container className="pt-2 sm:pt-4">
          <QuickRepeatOrderBanner lastOrder={recentOrders?.items[0] ?? null} />
        </Container>

        {(banners?.items?.length ?? 0) > 0 ? (
          <Container>
            <PromoBanners banners={banners.items} />
          </Container>
        ) : null}

        <Container>
          <CategorySection categories={visibleCategories.slice(0, 8)} />
        </Container>

        {(discounts?.items?.length ?? 0) > 0 ? (
          <Container>
            <PromoStrip discounts={discounts.items} />
          </Container>
        ) : null}

        {(popularProducts?.items?.length ?? 0) > 0 ? (
          <Container>
            <ProductSection
              cartProductIds={cartProductIds}
              favoriteProductIds={favoriteProductIds}
              products={popularProducts.items}
              title="Популярные товары"
              href={ROUTES.CATALOG}
              badge="Хиты продаж"
            />
          </Container>
        ) : null}

        {(discountedProducts?.items?.length ?? 0) > 0 ? (
          <Container>
            <ProductSection
              cartProductIds={cartProductIds}
              favoriteProductIds={favoriteProductIds}
              products={discountedProducts.items}
              title="Товары со скидкой"
              href="/catalog?has_discount=true"
              badge="Выгодные цены"
            />
          </Container>
        ) : null}

        {/* 2-колоночный сплит-блок доставки и самовывоза */}
        <Container>
          <DeliveryWidgets
            deliveryTitle={delivery?.delivery?.title ?? "Курьерская доставка"}
            deliveryDescription={delivery?.delivery?.description ?? "Доставка до двери"}
            deliveryPrice={delivery?.delivery?.base_price ?? delivery?.delivery?.price ?? null}
            freeFromAmount={delivery?.delivery?.free_from_amount ?? null}
            deliveryEnabled={delivery?.delivery?.enabled ?? null}
            pickupEnabled={delivery?.pickup?.enabled ?? null}
            pickupPrice={delivery?.pickup?.price ?? null}
            minOrderAmount={delivery?.delivery?.min_order_amount ?? null}
            pickupTitle={delivery?.pickup?.title ?? "Быстрый самовывоз"}
            pickupDescription={delivery?.pickup?.description ?? "Самовывоз из магазина"}
            currentCartAmount={Number(cart?.final_price ?? "0")}
          />
        </Container>

        {(newProducts?.items?.length ?? 0) > 0 ? (
          <Container>
            <ProductSection
              cartProductIds={cartProductIds}
              favoriteProductIds={favoriteProductIds}
              products={newProducts.items}
              title="Новинки каталога"
              href="/catalog?sort=newest"
              badge="Новые поступления"
            />
          </Container>
        ) : null}
      </main>
      <Footer />
    </>
  );
};

const getSelectedStoreId = async (): Promise<number | undefined> => {
  const cookieStore = await cookies();
  const storeId = Number(cookieStore.get("current_store_id")?.value);
  return Number.isInteger(storeId) && storeId > 0 ? storeId : undefined;
};

const Hero = ({ totalProducts }: { totalProducts: number }) => {
  return (
    <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-950 via-teal-900 to-slate-950 p-5 text-white shadow-2xl sm:p-12 lg:p-16">
      {/* Glow shapes */}
      <div className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-emerald-500/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -left-24 size-96 rounded-full bg-teal-500/10 blur-3xl" />

      <div className="relative z-10 max-w-2xl">
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-900/50 px-4 py-1.5 text-xs font-semibold tracking-wide text-emerald-300 backdrop-blur-md">
          <Sparkles className="text-emerald-400" size={14} />
          <span>Свежие продукты на каждый день</span>
          <span className="text-emerald-500">•</span>
          <span>100% свежесть</span>
        </div>

        <h1 className="mt-4 text-3xl leading-[1.15] font-extrabold tracking-tight sm:mt-6 sm:text-5xl lg:text-6xl">
          Свежие продукты{" "}
          <span className="bg-gradient-to-r from-emerald-400 to-teal-200 bg-clip-text text-transparent">
            прямо к вашему столу
          </span>
        </h1>

        <p className="mt-3 text-sm leading-relaxed text-slate-300 sm:mt-5 sm:text-lg">
          Выбирайте продукты из каталога и удобный способ получения заказа.
        </p>

        <div className="mt-5 flex flex-wrap items-center gap-2 sm:mt-8 sm:gap-4">
          <Link
            className="inline-flex h-12 items-center gap-2.5 rounded-xl bg-emerald-500 px-5 text-sm font-bold text-white shadow-lg shadow-emerald-500/25 transition-all duration-200 hover:scale-105 hover:bg-emerald-600 active:scale-95 sm:px-7"
            href={ROUTES.CATALOG}
          >
            Перейти в каталог
            <ArrowRight size={18} />
          </Link>
          <Link
            className="inline-flex h-10 items-center gap-2 rounded-xl px-3 text-xs font-semibold text-emerald-100 transition-all duration-200 hover:text-white active:scale-95 sm:h-12 sm:border sm:border-white/20 sm:bg-white/5 sm:px-6 sm:text-sm sm:text-white sm:backdrop-blur-md sm:hover:bg-white/10"
            href="/catalog?has_discount=true"
          >
            <Percent size={16} className="text-emerald-400" />
            Акции и скидки
          </Link>
        </div>

        <div className="mt-10 hidden grid-cols-3 gap-4 border-t border-white/10 pt-8 sm:grid sm:gap-6">
          <div>
            <span className="block text-2xl font-black text-emerald-400 sm:text-3xl">
              {totalProducts > 0 ? `${totalProducts}+` : "—"}
            </span>
            <span className="mt-1 block text-xs font-medium text-slate-200 sm:text-sm">
              Товаров в каталоге
            </span>
          </div>
          <div>
            <span className="block text-2xl font-black text-emerald-400 sm:text-3xl">Онлайн</span>
            <span className="mt-1 block text-xs font-medium text-slate-200 sm:text-sm">
              Каталог и оформление заказа
            </span>
          </div>
          <div>
            <span className="block text-2xl font-black text-emerald-400 sm:text-3xl">100%</span>
            <span className="mt-1 block text-xs font-medium text-slate-200 sm:text-sm">
              Гарантия свежести
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};

interface CategorySectionProps {
  categories: CategoryShortResponse[];
}

const CategorySection = ({ categories }: CategorySectionProps) => {
  return (
    <Section href={ROUTES.CATALOG} title="Популярные категории">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-8">
        {categories.map((category, index) => {
          const { Icon, colorClass } = getCategoryMeta(category.name);

          return (
            <Link
              className={`group relative flex flex-col items-center rounded-2xl border border-slate-200/70 bg-white p-4 text-center shadow-sm transition-all duration-300 hover:-translate-y-1.5 hover:border-emerald-500/40 hover:shadow-xl hover:shadow-emerald-950/5 ${index >= 4 ? "hidden md:flex" : ""}`}
              href={ROUTES.CATEGORY(category.slug)}
              key={category.id}
            >
              <span
                className={`mb-3 flex size-20 items-center justify-center overflow-hidden rounded-2xl ${colorClass} shadow-xs transition-transform duration-300 group-hover:scale-105`}
              >
                <CategoryThumbnail src={category.image_url} size={80}>
                  <Icon size={28} />
                </CategoryThumbnail>
              </span>
              <span className="line-clamp-2 text-xs leading-tight font-bold text-slate-800 transition-colors group-hover:text-emerald-700">
                {(category.name ?? "").trim()}
              </span>
              {category.products_count ? (
                <span className="mt-1 hidden text-[11px] font-medium text-slate-400 md:block">
                  {category.products_count} {formatProductsCount(category.products_count)}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>
    </Section>
  );
};

const getCategoryMeta = (name: string): { Icon: typeof Apple; colorClass: string } => {
  const lower = name.toLowerCase();

  if (lower.includes("фрукт") || lower.includes("ягод")) {
    return { Icon: Apple, colorClass: "bg-amber-50 text-amber-600" };
  }
  if (lower.includes("овощ") || lower.includes("зелен")) {
    return { Icon: Leaf, colorClass: "bg-emerald-50 text-emerald-600" };
  }
  if (lower.includes("молок") || lower.includes("сыр") || lower.includes("творог")) {
    return { Icon: Milk, colorClass: "bg-blue-50 text-blue-600" };
  }
  if (lower.includes("мясо") || lower.includes("птиц") || lower.includes("рыб")) {
    return { Icon: Beef, colorClass: "bg-rose-50 text-rose-600" };
  }
  if (lower.includes("хлеб") || lower.includes("выпечк")) {
    return { Icon: Wheat, colorClass: "bg-orange-50 text-orange-600" };
  }
  if (lower.includes("напит") || lower.includes("сок") || lower.includes("вод")) {
    return { Icon: Coffee, colorClass: "bg-cyan-50 text-cyan-600" };
  }
  if (lower.includes("слад") || lower.includes("конфет") || lower.includes("шоколад")) {
    return { Icon: Cookie, colorClass: "bg-purple-50 text-purple-600" };
  }

  return { Icon: ShoppingBag, colorClass: "bg-emerald-50 text-emerald-600" };
};

interface PromoStripProps {
  discounts: DiscountShortResponse[];
}

const PromoStrip = ({ discounts }: PromoStripProps) => {
  return (
    <section className="grid gap-4 md:grid-cols-3">
      {discounts.slice(0, 3).map((discount, index) => (
        <article
          className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white to-slate-50 p-6 shadow-sm transition-all duration-300 hover:border-emerald-500/30 hover:shadow-md"
          key={discount.id}
        >
          <div className="flex items-start justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/10 px-2.5 py-1 text-xs font-bold text-rose-600">
              <Percent size={13} />
              Акция дня
            </span>
            <span className="text-2xl font-black text-slate-500">0{index + 1}</span>
          </div>
          <h2 className="mt-3 text-lg font-bold text-slate-900 transition-colors group-hover:text-emerald-700">
            {discount.name}
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-500">
            {discount.discount_type === "percent"
              ? `Выгода до ${Number(discount.discount_value)}% на избранный ассортимент товаров.`
              : "Специальные выгодные условия для вашей корзины."}
          </p>
        </article>
      ))}
    </section>
  );
};

interface ProductSectionProps {
  title: string;
  href: string;
  products: ProductShortResponse[];
  cartProductIds: Set<number>;
  favoriteProductIds: Set<number>;
  badge?: string;
}

const ProductSection = ({
  badge,
  cartProductIds,
  favoriteProductIds,
  href,
  products,
  title,
}: ProductSectionProps) => {
  return (
    <Section href={href} title={title}>
      {badge ? (
        <span className="-mt-3 mb-4 inline-block text-xs font-semibold text-emerald-700">
          {badge}
        </span>
      ) : null}
      <div className="grid grid-cols-2 gap-3.5 sm:gap-4 lg:grid-cols-4">
        {products.slice(0, 8).map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            initialInCart={cartProductIds.has(product.id)}
            cartControl={
              <CatalogCartButton
                className="h-10 w-full font-bold"
                initialInCart={cartProductIds.has(product.id)}
                productId={product.id}
                productName={(product.name ?? "").trim()}
                minQuantity={product.min_quantity}
                quantityStep={product.quantity_step}
                unit={product.unit}
              />
            }
            favoriteControl={
              <CatalogFavoriteButton
                initialFavorite={favoriteProductIds.has(product.id)}
                productId={product.id}
                productName={(product.name ?? "").trim()}
              />
            }
          />
        ))}
      </div>
    </Section>
  );
};

const getAccessToken = async (): Promise<string | undefined> => {
  const cookieStore = await cookies();

  return cookieStore.get("access_token")?.value;
};

interface BannerItem {
  id: number;
  title: string;
  subtitle?: string | null;
  button_text?: string | null;
  badge?: string | null;
  link?: string | null;
  bg_color?: string;
  image_url?: string | null;
}

function bannerTextColor(color = "#059669") {
  if (!/^#[a-f0-9]{6}$/i.test(color)) return "white";
  const rgb = parseInt(color.slice(1), 16);
  const brightness = (rgb >> 16) * 299 + ((rgb >> 8) & 255) * 587 + (rgb & 255) * 114;
  return brightness > 145000 ? "#0f172a" : "white";
}

const PromoBanners = ({ banners }: { banners: BannerItem[] }) => {
  return (
    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {banners.slice(0, 3).map((b) => (
        <Link
          key={b.id}
          href={b.link || "/catalog"}
          className="group flex min-w-0 items-center gap-3 overflow-hidden rounded-3xl p-5 shadow-md transition-all duration-300 hover:scale-[1.02] hover:shadow-xl sm:p-6"
          style={{ backgroundColor: b.bg_color || "#059669", color: bannerTextColor(b.bg_color) }}
        >
          <div className="flex min-w-0 flex-1 flex-col items-start self-stretch [overflow-wrap:anywhere]">
            {b.badge && (
              <span className="max-w-full rounded-full bg-white/20 px-3 py-1 text-xs font-bold">
                {b.badge}
              </span>
            )}
            <h3 className="mt-3 text-xl leading-tight font-extrabold">{b.title}</h3>
            {b.subtitle && <p className="mt-1 text-sm">{b.subtitle}</p>}
            <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-xs font-bold transition-transform group-hover:translate-x-1">
              {b.button_text || "Смотреть акцию"} <ArrowRight size={14} />
            </span>
          </div>
          <BannerImage
            src={b.image_url}
            className="aspect-square h-auto w-1/3 max-w-40 shrink-0 rounded-xl object-contain"
          />
        </Link>
      ))}
    </section>
  );
};

const formatProductsCount = (count: number): string => {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod100 >= 11 && mod100 <= 19) return "товаров";
  if (mod10 === 1) return "товар";
  if (mod10 >= 2 && mod10 <= 4) return "товара";
  return "товаров";
};
