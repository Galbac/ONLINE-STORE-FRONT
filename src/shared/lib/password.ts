export const getPasswordRules = (password: string) => {
  const length = Array.from(password).length;
  return [
    { title: "Не менее 8 символов", isValid: length >= 8, progress: length > 0 && length < 8 ? ` (${length} из 8)` : "" },
    { title: "Минимум одна цифра", isValid: /\p{Nd}/u.test(password) },
    { title: "Минимум одна заглавная буква", isValid: /\p{Uppercase}/u.test(password) },
    { title: "Минимум одна строчная буква", isValid: /\p{Lowercase}/u.test(password) },
  ];
};

export const isValidPassword = (password: string) =>
  getPasswordRules(password).every((rule) => rule.isValid);
