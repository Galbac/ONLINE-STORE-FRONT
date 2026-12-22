export const labelFields = {
  brand: "Бренд",
  ingredients: "Состав",
  allergens: "Аллергены",
  storage: "Условия хранения",
} as const;

export const nutrients = {
  kcal: "Энергетическая ценность, ккал",
  protein: "Белки, г",
  fat: "Жиры, г",
  carbs: "Углеводы, г",
} as const;

export type FoodInfo = {
  gluten_free?: boolean | null;
  basis: "100 г" | "100 мл";
} & Partial<Record<keyof typeof labelFields | keyof typeof nutrients, string | null>>;

export function readFoodInfo(form: FormData): FoodInfo | null {
  const values: FoodInfo = { basis: form.get("food_basis") === "100 мл" ? "100 мл" : "100 г" };
  const gluten = form.get("food_gluten_free");
  if (gluten === "true" || gluten === "false") values.gluten_free = gluten === "true";
  const names = { ...labelFields, ...nutrients };
  for (const key of Object.keys(names) as Array<keyof typeof names>) {
    const value = String(form.get("food_" + key) ?? "").trim();
    if (value) values[key] = key in nutrients ? value.replace(",", ".") : value;
  }
  return Object.keys(values).length > 1 ? values : null;
}
