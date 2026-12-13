export const paymentMethodsText = (online: boolean, onDelivery: boolean): string => {
  if (online && onDelivery) return "Онлайн картой или через СБП, а также при получении";
  if (online) return "Онлайн картой или через СБП";
  if (onDelivery) return "Оплата при получении";
  return "Оплата временно недоступна";
};
