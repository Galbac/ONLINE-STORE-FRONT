import type { AdminCategoryListItemResponse } from "@/entities/admin-category";
import { AdminCategoriesView } from "./AdminCategoriesView";

interface AdminCategoriesPageProps {
  categories: AdminCategoryListItemResponse[];
  canDelete: boolean;
}

export const AdminCategoriesPage = ({ categories, canDelete }: AdminCategoriesPageProps) => {
  return <AdminCategoriesView initialCategories={categories} canDelete={canDelete} />;
};
