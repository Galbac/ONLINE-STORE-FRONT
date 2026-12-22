import { labelFields, nutrients } from "@/shared/lib/food-info";
import { cookies } from "next/headers";
import Link from "next/link";
import {
  ChevronRight,
  RotateCcw,
  ShieldCheck,
  Store,
  Truck,
} from "lucide-react";
import { deliveryApi, type DeliveryOptionsResponse, type PickupPointResponse } from "@/entities/delivery";
import { toPriceFormat } from "@/shared/lib/format";
import { cartApi, emptyCartResponse } from "@/entities/cart";
import { emptyFavoritesResponse, favoriteApi } from "@/entities/favorite";
import {
  productApi,
  ProductViewTracker,
  type ProductBreadcrumbResponse,
  type ProductDetailResponse,
} from "@/entities/product";
import { CatalogCartButton, CatalogFavoriteButton } from "@/features/catalog-product-actions";
import { ProductPurchaseActions } from "@/features/product-purchase-actions";
import { fallbackOnUnauthorized } from "@/shared/api";
import { LEGAL_DOCUMENTS, ROUTES } from "@/shared/config";
import { Container, ProductCard, BackButton } from "@/shared/ui";
import { Footer } from "@/widgets/footer";
import { ProductReviews } from "@/widgets/product-reviews";
import { KizlyarDeliveryZonesModal } from "./KizlyarDeliveryZonesModal";
import { ProductArticleCopy } from "./ProductArticleCopy";
import { ProductGallery } from "./ProductGallery";
import { ProductStoresStock } from "./ProductStoresStock";
import { serializeJsonLd } from "../lib/serializeJsonLd";

interface ProductPageProps {
  slug: string;
}

export const ProductPage = async ({ slug }: ProductPageProps) => {
  const accessToken = await getAccessToken();
  const cookieStore = await cookies();
  const selectedStoreId = Number(cookieStore.get("current_store_id")?.value);
  const storeParams =
    Number.isInteger(selectedStoreId) && selectedStoreId > 0 ? { store_id: selectedStoreId } : {};
  const product = await productApi.getBySlug(slug, {
    ...storeParams,
    with_breadcrumbs: true,
    with_similar: false,
  });

  const [similarProducts, crossSellProducts, cart, favorites, reviewSummary, deliveryOptions, pickupPoints] = await Promise.all([
    productApi.getSimilar(product.id, {
      ...storeParams,
      limit: 6,
      in_stock: true,
    }),
    productApi
      .getList({
        ...storeParams,
        limit: 4,
        category_slug: "sousy-i-specii",
        in_stock: true,
      })
      .catch(() => ({ items: [] as any[] })),
    fallbackOnUnauthorized(accessToken, (token) => cartApi.get(token, storeParams.store_id), emptyCartResponse),
    fallbackOnUnauthorized(
      accessToken,
      (token) => favoriteApi.getList({ page: 1, limit: 100 }, token, storeParams.store_id),
      emptyFavoritesResponse,
    ),
    productApi.getReviewSummary(product.id).catch(() => null),
    deliveryApi.getOptions().catch(() => null),
    deliveryApi.getAllPickupPoints().catch(() => null),
  ]);

  const favoriteProductIds = new Set(favorites.items.map((favoriteProduct) => favoriteProduct.id));
  const cartProductIds = new Set(cart.items.map((item) => item.product_id));
  const relatedProducts = similarProducts.items;
  const crossSellItems = crossSellProducts.items || [];

  const displayTitle = product.name;
  const pickupPoint = pickupPoints?.items.find((point) => point.id === selectedStoreId) ?? pickupPoints?.items.find((point) => !point.is_warehouse) ?? null;
  const stockQuantity = Number(product.stock_quantity);
  const hasStock = product.is_available && Number.isFinite(stockQuantity) && stockQuantity > 0;
  const hasLowStock = hasStock && isLowStock(product.stock_quantity);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    image: product.images.map((img) => img.url),
    description: product.description || `${product.name} со свежей доставкой на дом`,
    sku: String(product.id),
    category: product.category?.name,
    offers: {
      "@type": "Offer",
      priceCurrency: "RUB",
      price: product.price,
      availability: product.is_available
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
    },
    ...(reviewSummary &&
    reviewSummary.total > 0 &&
    Number.isFinite(reviewSummary.average_rating) &&
    reviewSummary.average_rating >= 1 &&
    reviewSummary.average_rating <= 5
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: reviewSummary.average_rating,
            reviewCount: reviewSummary.total,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
  };

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Главная",
        item:
          (process.env.NEXT_PUBLIC_SITE_URL || "https://eda-pobeda.ru").replace(/\/$/, "") ||
          ROUTES.HOME,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: product.category?.name || "Каталог",
        item: `${(process.env.NEXT_PUBLIC_SITE_URL || "https://eda-pobeda.ru").replace(/\/$/, "")}/catalog/${product.category?.slug || ""}`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: product.name,
        item: `${(process.env.NEXT_PUBLIC_SITE_URL || "https://eda-pobeda.ru").replace(/\/$/, "")}/product/${product.slug}`,
      },
    ],
  };

  return (
    <>
      <script
        id="product-jsonld"
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <script
        id="breadcrumb-jsonld"
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <main className="pb-20 md:pb-8">
        <ProductViewTracker productId={product.id} />
        <Container className="py-6">
          <div className="mb-4 flex items-center justify-between gap-4">
            <BackButton
              fallbackHref={
                product.category?.slug ? `/catalog/${product.category.slug}` : ROUTES.CATALOG
              }
            />
            <ProductBreadcrumbs breadcrumbs={product.breadcrumbs} product={product} />
          </div>

          <section className="grid grid-cols-1 gap-6 sm:gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(420px,0.95fr)]">
            <ProductGallery images={product.images} productName={product.name} />
            <div className="min-w-0">
              <p className="text-text-secondary mb-3 text-sm">
                {product.category?.name ?? "Каталог"}
              </p>
              <h1 className="text-text-primary text-2xl leading-tight font-bold break-words sm:text-4xl">
                {displayTitle}
              </h1>

              <div className="mt-4 flex items-center gap-2">
                <ProductArticleCopy
                  article={product.article || product.id.toString().padStart(6, "0")}
                />
              </div>

              {!product.stores_stock?.some(store => store.store_id === selectedStoreId) && (
                <p className={hasLowStock || !hasStock ? "mt-6 text-sm font-semibold text-error" : "mt-6 text-sm font-semibold text-success"}>
                  {hasStock ? "В наличии " + formatQuantity(product.stock_quantity) + " " + unitLabel(product.unit) : product.stock_display}
                </p>
              )}

              <ProductUnitInfo product={product} />
              <ProductStoresStock
                storesStock={product.stores_stock}
                initialStoreId={storeParams.store_id}
                unit={unitLabel(product.unit)}
              />

              {product.is_halal === true ? (
                <div className="my-3 flex items-center gap-3 rounded-2xl border border-emerald-300/80 bg-emerald-50/80 p-3.5 text-sm font-bold text-emerald-950">
                  <span lang="ar">حلال</span> Халяль
                </div>
              ) : null}

              {/* Freshness & Trust Guarantee */}
              <div className="my-4 flex items-center gap-3.5 rounded-2xl border border-emerald-200/60 bg-gradient-to-r from-emerald-50/70 to-teal-50/40 p-4 shadow-2xs">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
                  <ShieldCheck size={20} />
                </span>
                <div className="text-xs">
                  <p className="font-bold text-slate-900">Информация о покупке</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                    Условия покупки и возврата указаны в <Link className="underline" href={ROUTES.OFFER}>публичной оферте</Link>.
                  </p>
                </div>
              </div>

              <ProductPurchaseActions
                discountPercent={product.discount_percent}
                initialFavorite={favoriteProductIds.has(product.id)}
                initialCartItem={cart.items.find(item => item.product_id === product.id)}
                isAvailable={product.is_available}
                minQuantity={product.min_quantity}
                oldPrice={product.old_price}
                price={product.price}
                productId={product.id}
                productName={product.name}
                quantityStep={product.quantity_step}
                stockQuantity={product.stock_quantity}
                unit={product.unit}
              />

              <ProductDescription product={product} deliveryOptions={deliveryOptions} pickupPoint={pickupPoint} />
            </div>
          </section>

          <div id="reviews" className="mt-12 scroll-mt-[var(--store-header-height)]">
            <ProductReviews productId={product.id} />
          </div>

          <section className="mt-14">
            <h2 className="mb-5 text-2xl font-bold">Похожие товары</h2>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
              {relatedProducts.slice(0, 6).map((similarProduct) => (
                <ProductCard
                  key={similarProduct.id}
                  product={similarProduct}
                  initialInCart={cartProductIds.has(similarProduct.id)}
                  cartControl={
                    <CatalogCartButton
                      initialInCart={cartProductIds.has(similarProduct.id)}
                      productId={similarProduct.id}
                      productName={similarProduct.name}
                      minQuantity={similarProduct.min_quantity}
                      quantityStep={similarProduct.quantity_step}
                      unit={similarProduct.unit}
                    />
                  }
                  favoriteControl={
                    <CatalogFavoriteButton
                      initialFavorite={favoriteProductIds.has(similarProduct.id)}
                      productId={similarProduct.id}
                      productName={similarProduct.name}
                    />
                  }
                />
              ))}
            </div>
          </section>

          {crossSellItems.length > 0 ? (
            <section className="mt-14">
              <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-bold text-slate-900">
                    С этим товаром также покупают
                  </h2>
                  <p className="mt-0.5 text-sm text-slate-500">
                    Специи, соусы и маринады для кулинарных шедевров
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                {crossSellItems.slice(0, 4).map((crossItem) => (
                  <ProductCard
                    key={crossItem.id}
                    product={crossItem}
                    initialInCart={cartProductIds.has(crossItem.id)}
                    cartControl={
                      <CatalogCartButton
                        initialInCart={cartProductIds.has(crossItem.id)}
                        productId={crossItem.id}
                        productName={crossItem.name}
                        minQuantity={crossItem.min_quantity}
                        quantityStep={crossItem.quantity_step}
                        unit={crossItem.unit}
                      />
                    }
                    favoriteControl={
                      <CatalogFavoriteButton
                        initialFavorite={favoriteProductIds.has(crossItem.id)}
                        productId={crossItem.id}
                        productName={crossItem.name}
                      />
                    }
                  />
                ))}
              </div>
            </section>
          ) : null}

        </Container>
      </main>
      <Footer />
    </>
  );
};

interface ProductBreadcrumbsProps {
  breadcrumbs?: ProductBreadcrumbResponse[] | null | undefined;
  product: ProductDetailResponse;
}

const ProductBreadcrumbs = ({ breadcrumbs, product }: ProductBreadcrumbsProps) => {
  const items =
    breadcrumbs?.length && product.category
      ? breadcrumbs
      : product.category
        ? [product.category]
        : [];

  return (
    <nav className="text-text-secondary min-w-0 flex-1 flex flex-wrap items-center gap-2 break-words text-sm">
      <Link className="hover:text-accent-primary" href={ROUTES.HOME}>
        Главная
      </Link>
      <span>/</span>
      <Link className="hover:text-accent-primary" href={ROUTES.CATALOG}>
        Каталог
      </Link>
      {items.map((item) => (
        <span className="contents" key={`${item.id}-${item.slug}`}>
          <span>/</span>
          <Link className="hover:text-accent-primary" href={ROUTES.CATEGORY(item.slug)}>
            {item.name}
          </Link>
        </span>
      ))}
      <span>/</span>
      <span className="min-w-0 max-w-full break-all">{product.name}</span>
    </nav>
  );
};

interface ProductUnitInfoProps {
  product: ProductDetailResponse;
}

const ProductUnitInfo = ({ product }: ProductUnitInfoProps) => {
  return (
    <div className="my-5 grid grid-cols-3 gap-3 rounded-2xl border border-slate-100 bg-slate-50/50 p-3.5 shadow-2xs">
      <div className="min-w-0 text-center">
        <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Единица</p>
        <p className="mt-1 text-sm font-extrabold text-slate-800">{product.unit}</p>
      </div>
      <div className="min-w-0 border-x border-slate-200/80 px-2 text-center">
        <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
          Мин. заказ
        </p>
        <p className="mt-1 text-sm font-extrabold text-slate-800">
          {formatQuantity(product.min_quantity)} {unitLabel(product.unit)}
        </p>
      </div>
      <div className="min-w-0 text-center">
        <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
          Шаг заказа
        </p>
        <p className="mt-1 text-sm font-extrabold text-slate-800">
          {formatQuantity(product.quantity_step)} {unitLabel(product.unit)}
        </p>
      </div>
    </div>
  );
};

interface ProductDescriptionProps {
  product: ProductDetailResponse;
  deliveryOptions: DeliveryOptionsResponse | null;
  pickupPoint: PickupPointResponse | null;
}

const ProductDescription = ({ product, deliveryOptions, pickupPoint }: ProductDescriptionProps) => {
  return (
    <div className="mt-8 space-y-7">
      <section>
        <h2 className="mb-3 text-base font-bold">Описание</h2>
        {product.description ? (
          <p className="text-text-secondary whitespace-pre-wrap break-words text-sm leading-7">{product.description}</p>
        ) : (
          <p className="text-text-muted text-sm">Описание товара не указано.</p>
        )}
      </section>
      <section className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">Пищевая ценность и условия хранения</h3>
        {product.food_info ? (
          <dl className="mt-3 space-y-2 break-words text-sm">
            {product.food_info.gluten_free === true && <div><dt className="font-semibold">Маркировка</dt><dd>Без глютена</dd></div>}
            {(Object.keys(labelFields) as Array<keyof typeof labelFields>).map(key => product.food_info?.[key] && (
              <div key={key}><dt className="font-semibold">{labelFields[key]}</dt><dd>{product.food_info[key]}</dd></div>
            ))}
            {(Object.keys(nutrients) as Array<keyof typeof nutrients>).map(key => {
              const value = product.food_info?.[key];
              return value != null && (
                <div key={key} className="flex justify-between gap-2">
                  <dt>{nutrients[key]} на {product.food_info?.basis}</dt>
                  <dd className="font-semibold">{String(value).replace(".", ",")}</dd>
                </div>
              );
            })}
          </dl>
        ) : (
          <p className="mt-2 text-sm text-slate-500">Информация не указана. Проверьте маркировку на упаковке.</p>
        )}
      </section>

      <section>
        <h2 className="mb-4 text-base font-bold">Характеристики</h2>
        <dl className="space-y-3 text-sm">
          <Characteristic label="Категория" value={product.category?.name ?? "Каталог"} />
          <Characteristic
            label="Тип товара"
            value={
              product.product_type === "weight" ? "Весовой (на развес)" : "Штучный (фасованный)"
            }
          />
          <Characteristic label="Производитель" value="Не указан" />
          <Characteristic label="Срок годности" value="Смотрите маркировку на упаковке" />
        </dl>
      </section>

      {/* Delivery in City Widget */}
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between rounded-2xl border border-slate-200/80 bg-white p-4 text-sm font-bold text-slate-900 shadow-2xs">
          <span>Доставка и возврат</span>
          <ChevronRight
            className="text-slate-400 transition-transform group-open:rotate-90"
            size={18}
          />
        </summary>
        <section className="mt-3 space-y-3.5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
          <div className="flex items-start gap-3">
            <Truck size={17} className="mt-0.5 shrink-0 text-emerald-600" />
            <div className="min-w-0 text-xs">
              <p className="font-bold text-slate-800">Курьерская доставка</p>
              <p className="mt-1 text-slate-500">{deliveryOptions ? deliveryOptions.delivery.enabled ? deliveryOptions.delivery.description || "Стоимость и доступные интервалы рассчитываются по адресу при оформлении." : "Курьерская доставка сейчас недоступна." : "Информация о доставке уточняется при оформлении."}</p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Store size={17} className="mt-0.5 shrink-0 text-slate-500" />
            <div className="min-w-0 text-xs">
              <p className="font-bold text-slate-800">Самовывоз</p>
              <p className="mt-1 break-words text-slate-500">{deliveryOptions?.pickup.enabled === false ? "Самовывоз сейчас недоступен." : pickupPoint ? `${pickupPoint.name}: ${pickupPoint.city}, ${pickupPoint.address}` : "Пункт самовывоза можно выбрать при оформлении."}</p>
              {deliveryOptions?.pickup.enabled && deliveryOptions.pickup.price != null ? <p className="mt-1 text-slate-500">Стоимость: {toPriceFormat(deliveryOptions.pickup.price)}</p> : null}
            </div>
          </div>
          <div className="flex items-start gap-3">
            <RotateCcw size={17} className="mt-0.5 shrink-0 text-slate-500" />
            <Link className="text-xs text-emerald-700 underline" href={LEGAL_DOCUMENTS.offer.href}>{LEGAL_DOCUMENTS.offer.title}</Link>
          </div>
          <KizlyarDeliveryZonesModal options={deliveryOptions} initialCity={pickupPoint?.city ?? ""} />
        </section>
      </details>
    </div>
  );
};

interface CharacteristicProps {
  label: string;
  value: string;
}

const Characteristic = ({ label, value }: CharacteristicProps) => {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-4">
      <dt className="text-text-muted border-border overflow-hidden border-b border-dotted">
        {label}
      </dt>
      <dd className="break-words">{value}</dd>
    </div>
  );
};

const isLowStock = (stockQuantity: string): boolean => {
  const stock = Number(stockQuantity);

  return Number.isFinite(stock) && stock > 0 && stock <= 6;
};

const getAccessToken = async (): Promise<string | undefined> => {
  const cookieStore = await cookies();

  return cookieStore.get("access_token")?.value;
};

const formatQuantity = (value: string): string => {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return value;
  }

  return parsed.toLocaleString("ru-RU", { maximumFractionDigits: 3 });
};

const unitLabel = (unit?: string | null): string => {
  if (!unit) return "";
  const [, unitName] = unit.split(" ");

  return unitName ?? unit;
};
