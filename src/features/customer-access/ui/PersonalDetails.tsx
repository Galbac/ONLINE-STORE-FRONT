import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, MapPin } from "lucide-react";
import type { AccessComplete } from "@/entities/auth";
import { deliveryApi, type PickupPointResponse } from "@/entities/delivery";
import { ROUTES, profileFields, type ProfileField } from "@/shared/config";
import { normalizePhoneNumber } from "@/shared/lib/format/phone";
import { isValidPassword } from "@/shared/lib/password";
import { buttonClass, inputClass, linkClass, Password, Phone } from "./Controls";

interface Props {
  required: ProfileField[];
  byEmail: boolean;
  busy: boolean;
  error: string;
  cancel: () => void;
  finish: (data: Omit<AccessComplete, "ticket">, store?: PickupPointResponse) => void;
}

export function PersonalDetails({ required, byEmail, busy, error, cancel, finish }: Props) {
  const [consent, setConsent] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [page, setPage] = useState(0);
  const [fields, setFields] = useState({
    name: "",
    surname: "",
    patronymic: "",
    birth_date: "",
    phone: "",
    email: "",
    password: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [points, setPoints] = useState<PickupPointResponse[]>();
  const [city, setCity] = useState("");
  const [retry, setRetry] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const set = (field: keyof typeof fields, value: string) => {
    setFields((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: "" }));
  };
  useEffect(() => {
    if (page !== 2) return;
    const controller = new AbortController();
    setLoadFailed(false);
    deliveryApi
      .getAllPickupPoints({ only_active: true }, controller.signal)
      .then(({ items }) => setPoints(items.filter((p) => p.is_active && p.city)))
      .catch(() => {
        if (!controller.signal.aborted) setLoadFailed(true);
      });
    return () => controller.abort();
  }, [page, retry]);

  const names = ["name", "surname", "patronymic"] as const;
  const yesterday = new Date(Date.now() - 86400000).toLocaleDateString("sv-SE");
  const pageErrors = () => {
    const problems: Record<string, string> = {};
    if (page === 0) {
      if (!consent) problems.consent = "Дайте согласие на обработку персональных данных";
      for (const key of names) {
        if (required.includes(key) && !fields[key].trim()) problems[key] = "Обязательное поле";
      }
      if (byEmail && !/^\+7\d{10}$/.test(normalizePhoneNumber(fields.phone)))
        problems.phone = "Проверьте номер";
      if (required.includes("password") && !isValidPassword(fields.password))
        problems.password = "Проверьте требования к паролю";
      if (!byEmail && required.includes("email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email.trim()))
        problems.email = "Проверьте почту";
    }
    if (page === 1 && ((required.includes("birth_date") && !fields.birth_date) ||
        (fields.birth_date && (fields.birth_date < "1900-01-01" || fields.birth_date > yesterday))))
      problems.birth_date = "Проверьте дату рождения";
    return problems;
  };
  const problems = pageErrors();
  const next = () => {
    setErrors(problems);
    if (!Object.keys(problems).length) setPage(page + 1);
  };
  const save = (store?: PickupPointResponse) =>
    finish(
      {
        name: fields.name.trim() || undefined,
        surname: fields.surname.trim() || undefined,
        patronymic: fields.patronymic.trim() || undefined,
        birth_date: fields.birth_date || undefined,
        phone: byEmail ? normalizePhoneNumber(fields.phone) : undefined,
        email: fields.email || undefined,
        password: fields.password || undefined,
        pickup_point_id: store?.id,
        agreed_to_privacy: consent,
        marketing_consent: marketing,
      },
      store,
    );

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (page < 2 && !busy) next();
      }}
    >
      <div className="flex items-center justify-between text-sm">
        <button
          type="button"
          disabled={busy}
          className={linkClass + " flex items-center gap-1"}
          onClick={() => (city ? setCity("") : page ? setPage(page - 1) : cancel())}
        >
          <ChevronLeft size={18} /> Назад
        </button>
        <span className="text-slate-500">Личные данные · {page + 1} из 3</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full bg-emerald-600 transition-all"
          style={{ width: ((page + 1) / 3) * 100 + "%" }}
        />
      </div>
      {page === 0 && (
        <>
          <h1 className="text-2xl font-bold">Как к вам обращаться?</h1>
          <p className="text-sm leading-relaxed text-slate-600">
            Эти данные помогут курьеру связаться с вами по поводу заказа.
          </p>
          {names.map((key, i) => (
            <label key={key} className="block text-sm font-medium">
              {profileFields[key]}
              {!required.includes(key) && " (необязательно)"}
              <input
                name={key}
                maxLength={100}
                autoComplete={["given-name", "family-name", "additional-name"][i]}
                required={required.includes(key)}
                onBlur={() => setErrors(prev => ({ ...prev, [key]: problems[key] ?? "" }))}
                aria-invalid={!!errors[key]}
                className={inputClass + " aria-invalid:border-red-600"}
                value={fields[key]}
                onChange={(e) => set(key, e.target.value)}
              />
              {errors[key] && (
                <span role="alert" className="text-xs text-red-700">
                  {errors[key]}
                </span>
              )}
            </label>
          ))}
          {byEmail && <Phone error={errors.phone} value={fields.phone} change={(value) => set("phone", value)} />}
          {!byEmail && required.includes("email") && (
            <label className="block text-sm font-medium">
              Электронная почта
              <input
                name="email"
                type="email"
                autoComplete="email"
                required
                className={inputClass}
                value={fields.email}
                onChange={(e) => set("email", e.target.value)}
              />
            </label>
          )}
          {required.includes("password") && (
            <Password error={errors.password} create value={fields.password} change={(v) => set("password", v)} />
          )}
          <div className="space-y-3 text-sm leading-5 text-slate-600">
            <label className="flex items-start gap-3">
              <input
                className="mt-0.5 size-5 shrink-0 accent-emerald-700"
                type="checkbox"
                checked={consent}
                required
                aria-invalid={!!errors.consent}
                onChange={(e) => {
                  setConsent(e.target.checked);
                  setErrors((prev) => ({ ...prev, consent: "" }));
                }}
              />
              <span>
                Даю{" "}
                <Link target="_blank" className={linkClass} href={ROUTES.PERSONAL_DATA_CONSENT}>
                  согласие на обработку персональных данных
                </Link>{" "}
                и принимаю{" "}
                <Link target="_blank" className={linkClass} href={ROUTES.OFFER}>
                  оферту
                </Link>
              </span>
            </label>
            <label className="flex items-start gap-3">
              <input
                className="mt-0.5 size-5 shrink-0 accent-emerald-700"
                type="checkbox"
                checked={marketing}
                onChange={(e) => setMarketing(e.target.checked)}
              />
              <span>Хочу получать информацию о скидках и акциях</span>
            </label>
            <Link target="_blank" className={linkClass + " block text-xs"} href={ROUTES.PRIVACY}>
              Политика конфиденциальности
            </Link>
          </div>
          {errors.consent && (
            <p role="alert" className="text-sm text-red-700">
              {errors.consent}
            </p>
          )}
        </>
      )}
      {page === 1 && (
        <>
          <h1 className="text-2xl font-bold">Дата рождения</h1>
          <label className="block text-sm font-medium">
            День, месяц и год{!required.includes("birth_date") && " (необязательно)"}
            <input
              name="birth_date"
              type="date"
              autoComplete="bday"
              className={inputClass}
              required={required.includes("birth_date")}
              min="1900-01-01"
              max={yesterday}
              value={fields.birth_date}
              onChange={(e) => set("birth_date", e.target.value)}
            />
          </label>
        </>
      )}
      {page < 2 ? (
        <button type="submit" disabled={busy || Object.keys(problems).length > 0} className={buttonClass}>Продолжить</button>
      ) : (
        <>
          <h1 className="text-2xl font-bold">{city ? "Выберите магазин" : "Выберите город"}</h1>
          {loadFailed || points?.length === 0 ? (
            <div role="alert" className="text-sm">
              Нет доступных магазинов.{" "}
              <button type="button" className={linkClass} onClick={() => setRetry(retry + 1)}>
                Обновить
              </button>
            </div>
          ) : !points ? (
            <p role="status">Загружаем магазины…</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {!city
                ? Array.from(new Set(points.map((p) => p.city))).map((name) => (
                    <button
                      type="button"
                      key={name}
                      className="flex w-full items-center justify-between py-4 hover:text-emerald-700"
                      onClick={() => setCity(name)}
                    >
                      {name}
                      <ChevronRight size={18} />
                    </button>
                  ))
                : points
                    .filter((p) => p.city === city)
                    .map((point) => (
                      <button
                        type="button"
                        key={point.id}
                        disabled={busy}
                        onClick={() => save(point)}
                        className="flex w-full items-center gap-3 py-4 text-left hover:text-emerald-700"
                      >
                        <MapPin className="shrink-0 text-emerald-700" size={20} />
                        <span className="flex-1 font-semibold">
                          {point.name}
                          <span className="block text-sm font-normal text-slate-600">
                            {point.address}
                          </span>
                        </span>
                        <ChevronRight size={18} />
                      </button>
                    ))}
            </div>
          )}
          {!required.includes("city") && (
            <button type="button" disabled={busy} className={linkClass} onClick={() => save()}>
              Выбрать позже
            </button>
          )}
          {busy && <p role="status">Сохраняем профиль…</p>}
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </form>
  );
}
