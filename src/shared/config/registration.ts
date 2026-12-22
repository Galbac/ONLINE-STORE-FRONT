export const registrationMethods = ["email", "sms", "call"] as const;
export type RegistrationMethod = (typeof registrationMethods)[number];

export const registrationLabels: Record<RegistrationMethod, string> = {
  email: "Код на почту",
  sms: "Код по СМС",
  call: "Звонок с вашего номера",
};

export const loginLabels = {
  phone_password: "Телефон и пароль",
  email_password: "Почта и пароль",
  ...registrationLabels,
};
export const profileFields = {
  name: "Имя", surname: "Фамилия", patronymic: "Отчество", birth_date: "Дата рождения",
  city: "Город и магазин", email: "Почта", password: "Пароль",
};
export type LoginMethod = keyof typeof loginLabels;
export type ProfileField = keyof typeof profileFields;
export type AuthChannel = "app" | "website";
export interface ChannelAuthSettings {
  login: LoginMethod[];
  registration: RegistrationMethod[];
  recovery: RegistrationMethod[];
  required_fields: ProfileField[];
}
export type CustomerAuthSettings = Record<AuthChannel, ChannelAuthSettings>;
