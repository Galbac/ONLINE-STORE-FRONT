"use client";

import { decimalInputProps } from "@/shared/lib/decimal-input";
import Image from "next/image";
import { useEffect, useState, type ChangeEvent } from "react";

const transliteration = "a b v g d e yo zh z i y k l m n o p r s t u f h ts ch sh sch - y - e yu ya".split(" ");
const letters = Object.fromEntries([..."абвгдеёжзийклмнопрстуфхцчшщъыьэюя"].map((char, index) => [char, transliteration[index]]));

export function fillSlug(event: ChangeEvent<HTMLInputElement>) {
  const field = event.target.form?.elements.namedItem("slug");
  if (!(field instanceof HTMLInputElement) || (field.value && field.value !== field.dataset.generated)) return;
  const slug = [...event.target.value.toLowerCase()].map(char => letters[char] ?? char).join("")
    .replace(/[^a-z0-9]+/g, "-").slice(0, 200).replace(/^-|-$/g, "");
  field.value = slug;
  field.dataset.generated = slug;
}

export function UnitSelect({ unit = "шт" }: {unit?: string}) {
  return <select name="unit" required defaultValue={unit} className="h-11 w-full rounded-lg border px-3 text-sm">
    {Array.from(new Set(["шт", "кг", "г", "л", "мл", "уп", unit])).map(value =>
      <option key={value} value={value}>{value}</option>)}
  </select>;
}

export function FilePreview({ file, className = "h-40 w-full object-contain" }: {file: File; className?: string}) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return src ? <Image unoptimized width={320} height={160} alt={file.name} src={src} className={className} /> : null;
}

export function numberProps(name: string) {
  const integer = name === "sort_order";
  const price = name === "price" || name === "old_price";
  if (!integer && !price && !["quantity_step","min_quantity","low_stock_threshold"].includes(name)) {
    if (name === "slug") return {
      required: true,
      minLength: 2,
      pattern: "[a-z0-9_\\-]+",
      title: "Строчные латинские буквы, цифры, дефис или подчёркивание",
    };
    return name === "name" ? {required: true, minLength: 2, maxLength: 255, pattern: ".*\\S.*\\S.*"} : {};
  }
  if (integer) return {
    required: true,
    pattern: "[0-9]+",
    onInput: ({ currentTarget: field }: React.FormEvent<HTMLInputElement>) => {
      field.value = field.value.replace(/[^0-9.,+\-\s]+$/u, "");
      field.setCustomValidity(field.value && !/^[0-9]+$/.test(field.value) ? "Введите целое число" :
        Number(field.value) > 2147483647 ? "Укажите число до 2147483647" : "");
    },
  };
  const decimal = decimalInputProps(price ? 2 : 3);
  return {
    ...decimal,
    required: name !== "old_price",
    onInput: (event: React.FormEvent<HTMLInputElement>) => {
      const field = event.currentTarget;
      field.value = field.value.replace(/[^0-9.,+\-\s]+$/u, "");
      decimal.onInput(event);
      if (field.value && Number(field.value) === 0 && ["price", "quantity_step", "min_quantity"].includes(name)) {
        field.setCustomValidity("Введите число больше нуля");
      }
      if (price && field.form?.classList.contains("shift-product")) {
        const regular = field.form.elements.namedItem("old_price");
        const current = field.form.elements.namedItem("price");
        if (regular instanceof HTMLInputElement && current instanceof HTMLInputElement) {
          const invalid = regular.value && current.value && Number(regular.value) <= Number(current.value);
          regular.setCustomValidity(regular.validity.patternMismatch ? decimal.title :
            invalid ? "Цена до скидки должна быть выше текущей." : "");
          if (!invalid) regular.removeAttribute("aria-invalid");
        }
      }
    },
  };
}
