const reviewForm = new Intl.PluralRules("ru");

export const formatReviewCount = (count: number): string => {
  const form = reviewForm.select(count);
  return `${count} ${form === "one" ? "отзыв" : form === "few" ? "отзыва" : "отзывов"}`;
};
