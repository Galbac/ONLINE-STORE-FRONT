import type { FoodInfo } from "@/shared/lib/food-info";
export interface AdminProductCategoryResponse {
  id: number;
  name: string;
}

export interface AdminProductListItemResponse {
  preview_image_url?: string | null;
  total_views?: number | null;
  id: number;
  name: string;
  slug: string;
  sku?: string | null;
  barcode?: string | null;
  category?: AdminProductCategoryResponse | null;
  price: string;
  unit: string;
  product_type: string;
  stock_quantity: string;
  low_stock_threshold: string;
  is_active: boolean;
  is_available: boolean;
  sync_status?: string | null;
  external_1c_id?: string | null;
}

export interface AdminProductListResponse {
  items: AdminProductListItemResponse[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export interface AdminProductSeoPayload {
  meta_description?: string | null;
  meta_title?: string | null;
}

export interface AdminProductCreateRequest {
  barcode?: string | null;
  category_id: number;
  description?: string | null;
  food_info?: FoodInfo | null;
  is_active: boolean;
  is_available: boolean;
  low_stock_threshold: string;
  meta_description?: string | null;
  meta_title?: string | null;
  min_quantity: string;
  name: string;
  old_price?: string | null;
  price: string;
  product_type: string;
  quantity_step: string;
  seo?: AdminProductSeoPayload | null;
  sku?: string | null;
  slug: string;
  stock_quantity: string;
  unit: string;
}

export interface AdminProductImageResponse {
  id: number;
  product_id?: number | null;
  file_id?: number | null;
  url: string;
  sort_order: number;
  is_main?: boolean | null;
  created_at?: string | null;
}

export interface AdminProductDetailResponse extends Omit<AdminProductCreateRequest, "category_id"> {
  id: number;
  category_id: number | null;
  external_1c_id?: string | null;
  has_store_stock?: boolean | null;
  images: AdminProductImageResponse[];
  sync_status?: string | null;
}

export type AdminProductUpdateRequest = Partial<Omit<AdminProductCreateRequest, "category_id">> & {
  category_id?: number | null;
};

export interface AdminProductUpdateResponse {
  id: number;
  name: string;
  slug: string;
  price: string;
  is_active: boolean;
  is_available: boolean;
  updated_at: string;
}

export interface AdminProductStockRequest {
  low_stock_threshold?: string;
  reason?: string;
  stock_quantity: string;
}

export interface ProductStockResponse {
  stock_quantity: string;
  low_stock_threshold: string;
  id: number;
  is_available: boolean;
  stock_display: string;
  updated_at: string;
}

export interface AdminProductAvailabilityRequest {
  is_available: boolean;
  reason?: string | null;
}

export interface ProductAvailabilityResponse {
  id: number;
  is_available: boolean;
  reason?: string | null;
  updated_at: string;
}

export interface AdminProductImagesSortItem {
  image_id: number;
  is_main?: boolean;
  sort_order: number;
}

export interface AdminProductImagesSortRequest {
  images: AdminProductImagesSortItem[];
}

export interface AdminProductImagesSortResponse {
  items: AdminProductImageResponse[];
}

export interface AdminMessageResponse {
  message: string;
}

export type AdminUploadEntityType = "product" | "category" | "banner" | "pickup_point" | "other";

export interface AdminUploadImageRequest {
  entity_type?: AdminUploadEntityType | null;
  file: File;
}

export interface AdminUploadImageResponse {
  id: number;
  url: string;
  original_filename: string;
  mime_type: string;
  size: number;
  storage_type: string;
  entity_type?: string | null;
  created_at: string;
  stored_filename: string;
}

export interface AdminProductImageCreateRequest {
  file: File;
  is_main: boolean;
  sort_order: number;
}

export interface AdminProductListParams {
  views_period?: ProductViewPeriod;
  views_from?: string;
  views_to?: string;
  has_views?: string;
  has_image?: string;
  category_id?: string;
  in_stock?: string;
  is_active?: string;
  is_available?: string;
  limit?: string;
  low_stock?: string;
  page?: string;
  product_type?: string;
  q?: string;
  sort?: string;
  sync_status?: string;
}


export interface AdminProductStoreResponse {
  store_id: number;
  store_name: string;
  address: string;
  stock_quantity: string;
  reserved_quantity: string;
  price: string;
  old_price: string | null;
  uses_base_price: boolean;
  customer_price?: string;
}

export interface AdminProductStoreUpdateRequest {
  stock_quantity?: string;
  price?: string | null;
  old_price?: string | null;
}

export type ProductViewPeriod = "all" | "today" | "yesterday" | "week" | "month" | "3m" | "6m" | "12m" | "custom";

export interface ProductViewStats {
  date_from: string | null;
  date_to: string;
  total_views: number;
  unique_visitors: number;
}
