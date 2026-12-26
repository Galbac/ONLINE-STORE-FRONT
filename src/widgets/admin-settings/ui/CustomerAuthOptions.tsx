import { Monitor, Smartphone } from "lucide-react";
import {
  loginLabels,
  profileFields,
  registrationLabels,
  type AuthChannel,
  type CustomerAuthSettings,
  type ChannelAuthSettings,
} from "@/shared/config";

const groups = [
  ["login", "Способы входа", loginLabels],
  ["registration", "Дополнительные способы регистрации", registrationLabels],
  ["recovery", "Восстановление пароля", registrationLabels],
  ["required_fields", "Обязательные поля при регистрации", profileFields],
] as const;

function selectedMethods(form: FormData, channel: AuthChannel, key: keyof ChannelAuthSettings) {
  const values = form.getAll(channel + "." + key);
  if (key === "registration") {
    for (const method of form.getAll(channel + ".login")) {
      if (method === "sms" || method === "call") values.push(method);
    }
  }
  return values;
}

export function hasAccessMethods(form: FormData) {
  return (["website", "app"] as const).every((channel) => {
    const login = selectedMethods(form, channel, "login");
    const needsRecovery = login.some((method) => method === "phone_password" || method === "email_password");
    return login.length > 0 && selectedMethods(form, channel, "registration").length > 0 &&
      (!needsRecovery || selectedMethods(form, channel, "recovery").length > 0);
  });
}

export function readCustomerAuth(form: FormData, previous: CustomerAuthSettings) {
  let changed = false;
  function read(channel: AuthChannel) {
    const fields = groups.map(([key, , labels]) => {
      const checked = selectedMethods(form, channel, key);
      const values = Object.keys(labels).filter((value) => checked.includes(value));
      const old: string[] = previous[channel][key];
      if (old.length !== values.length || values.some((v) => !old.includes(v))) changed = true;
      return [key, values];
    });
    return Object.fromEntries(fields) as ChannelAuthSettings;
  }
  const result = { website: read("website"), app: read("app") };
  return changed ? result : undefined;
}

export function CustomerAuthOptions({ value }: { value: CustomerAuthSettings }) {
  return (
    <section id="store-auth" tabIndex={-1} className="scroll-mt-24 space-y-3 md:col-span-2 xl:col-span-3">
      <h3 className="font-bold">Авторизация и регистрация</h3>
      <p className="text-xs leading-relaxed text-slate-600">
        СМС и звонок работают и для входа, и для регистрации. После подтверждения номера
        покупатель войдёт в свой профиль или заполнит данные для нового. Если включён вход с паролем,
        выберите хотя бы один способ восстановления.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {(["website", "app"] as const).map((channel) => {
          const Icon = channel === "website" ? Monitor : Smartphone;
          return (
            <div
              key={channel}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <h4 className="flex items-center gap-2 font-bold">
                <Icon size={18} className="text-emerald-700" />
                {channel === "website" ? "Сайт магазина" : "Приложение"}
              </h4>
              {groups.map(([key, title, labels]) => (
                <fieldset key={key} className="mt-5">
                  <legend className="mb-2 text-xs font-bold text-slate-600">{title}</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {Object.entries(labels).filter(([method]) => {
                      if (key !== "registration" || method === "email") return true;
                      // Preserve older settings that enabled a phone method only for registration.
                      return value[channel].registration.some((m) => m === method) &&
                        !value[channel].login.some((m) => m === method);
                    }).map(([method, label]) => (
                      <label
                        key={method}
                        className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm has-checked:border-emerald-200 has-checked:bg-emerald-50 has-checked:text-emerald-900"
                      >
                        <input
                          type="checkbox"
                          name={channel + "." + key}
                          value={method}
                          defaultChecked={(value[channel][key] as string[]).includes(method)}
                          className="size-4 shrink-0 accent-emerald-700"
                        />
                        {key === "login" && (method === "sms" || method === "call")
                          ? label + " · вход и регистрация"
                          : label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}
