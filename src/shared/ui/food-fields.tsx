import { decimalInputProps } from "@/shared/lib/decimal-input";
import { labelFields, nutrients, type FoodInfo } from "@/shared/lib/food-info";

const inputStyle = "mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm";

export function FoodFields({ info }: { info?: FoodInfo | null }) {
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-bold">Информация с упаковки</legend>
      <div className="grid gap-3 md:grid-cols-2">
        {(Object.keys(labelFields) as Array<keyof typeof labelFields>).map(key => (
          <label key={key} className="text-sm">
            {labelFields[key]}
            <textarea name={"food_" + key} defaultValue={info?.[key] ?? ""} className={inputStyle}
              maxLength={key === "brand" ? 150 : key === "ingredients" ? 4000 : 1000} />
          </label>
        ))}
      </div>
      <label className="block text-sm">
        Маркировка «Без глютена»
        <select name="food_gluten_free" defaultValue={String(info?.gluten_free ?? "")} className={inputStyle}>
          <option value="">Нет данных</option>
          <option value="true">Подтверждена на упаковке</option>
          <option value="false">Такой маркировки нет</option>
        </select>
      </label>
      <label className="block text-sm">
        Пищевая ценность на
        <select name="food_basis" defaultValue={info?.basis ?? "100 г"} className={inputStyle}>
          <option>100 г</option>
          <option>100 мл</option>
        </select>
      </label>
      <div className="grid gap-3 md:grid-cols-2">
        {(Object.keys(nutrients) as Array<keyof typeof nutrients>).map(key => (
          <label key={key} className="text-sm">
            {nutrients[key]}
            <input name={"food_" + key} defaultValue={info?.[key] ?? ""} {...decimalInputProps()}
              min="0" max={key === "kcal" ? 1200 : 100} className={inputStyle} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
