export const registrationMethods = ["email", "sms", "call"] as const;
export type RegistrationMethod = (typeof registrationMethods)[number];

export const registrationLabels: Record<RegistrationMethod, string> = {
  email: "Код на почту",
  sms: "Код по СМС",
  call: "Звонок с вашего номера",
};
