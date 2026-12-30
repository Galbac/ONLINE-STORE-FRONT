import type { RepeatOrderResponse } from "../types";

const quantity = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });

export const formatRepeatOrderMessage = ({
  message,
  warnings,
}: Pick<RepeatOrderResponse, "message" | "warnings">): string => {
  if (!warnings.length) return message;

  const details = warnings.map((item) => {
    const added = Number(item.added_quantity);
    const requested = Number(item.requested_quantity);
    const unit = item.unit ? ` ${item.unit}` : "";
    const amount = added > 0 && added < requested
      ? ` (добавлено ${quantity.format(added)}${unit} из ${quantity.format(requested)}${unit})`
      : "";
    return `${item.product_name} — ${item.reason}${amount}`;
  });
  return ["Заказ повторён с изменениями", ...details].join("\n");
};
