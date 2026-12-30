import type { FormEvent } from "react";

// Some number inputs drop a comma before React receives the typed or pasted value.
export function decimalInputProps(places: 2 | 3 = 2) {
  const pattern = `[0-9]+([.][0-9]{1,${places}})?`;
  const format = new RegExp(`^${pattern}$`);
  const title = `Укажите число с точкой или запятой, до ${places} знаков после разделителя`;

  return {
    type: "text",
    inputMode: "decimal",
    pattern,
    title,
    onInput: ({ currentTarget: field }: FormEvent<HTMLInputElement>) => {
      if (field.value.includes(",")) {
        const caret = field.selectionStart;
        field.value = field.value.replaceAll(",", ".");
        if (typeof caret === "number") field.setSelectionRange(caret, caret);
      }
      const value = field.value;
      let error = "";
      if (value && !format.test(value)) error = title;
      else if (value && field.min && Number(value) < Number(field.min)) {
        error = `Минимум — ${field.min.replace(".", ",")}`;
      } else if (value && field.max && Number(value) > Number(field.max)) {
        error = `Максимум — ${field.max.replace(".", ",")}`;
      }
      field.setCustomValidity(error);
    },
  } as const;
}
