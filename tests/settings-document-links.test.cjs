const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const moduleFor = (file, imports, extra = "") => {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, "..", file), "utf8") + extra, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText, { module, exports: module.exports, require: name => { assert.ok(name in imports, name); return imports[name]; }, URL });
  return module.exports;
};
const { ROUTES: routes } = moduleFor("src/shared/config/routes.ts", {});
const { LEGAL_DOCUMENTS } = moduleFor("src/shared/config/legalDocuments.ts", { "./routes": { ROUTES: routes } });
const plain = object => JSON.parse(JSON.stringify(object));

test("legal documents use fixed names and routes", () => {
  assert.deepEqual(Object.values(LEGAL_DOCUMENTS).map(({ href, title }) => [href, title]), [
    ["/offer", "Публичная оферта"],
    ["/privacy", "Политика конфиденциальности"],
    ["/personal-data-consent", "Согласие на обработку персональных данных"],
    ["/cookies", "Политика использования cookie"],
  ]);
});

const mobileHome = moduleFor("src/widgets/admin-settings/ui/MobileHomeEditor.tsx", {
  react: require("react"), "react/jsx-runtime": require("react/jsx-runtime"), "lucide-react": require("lucide-react"),
  "@/entities/admin-category": {}, "@/shared/api": {},
  "@/shared/lib/pwa-install/appStores": moduleFor("src/shared/lib/pwa-install/appStores.ts", {}),
});

const { getSettingsPayload, accessMethodError } = moduleFor("src/widgets/admin-settings/ui/AdminSettingsView.tsx", {
  "@/shared/config/adminApp": moduleFor("src/shared/config/adminApp.ts", {}),
  "@/shared/lib/decimal-input": moduleFor("src/shared/lib/decimal-input.ts", {}),
  "@/features/address-search": {},
  "@/shared/ui/AdminSection": {}, "@/shared/lib/hooks/useLiveReload": {}, "@/shared/ui/action-dialog": {},
  "@/shared/ui/ReadySubmit": { ReadySubmit: "button" },
  "@/shared/lib/useFormChanges": {}, "@/shared/ui/phone-input": {},
  react: {}, "react/jsx-runtime": require("react/jsx-runtime"), "lucide-react": {},
  "@/entities/admin-settings": {}, "@/shared/api": {}, "@/shared/lib/format": {}, "@/entities/settings": {},
  "./CustomerAuthOptions": moduleFor("src/widgets/admin-settings/ui/CustomerAuthOptions.tsx", {
    "@/shared/config": moduleFor("src/shared/config/registration.ts", {}),
    "lucide-react": {}, "react/jsx-runtime": require("react/jsx-runtime"),
  }),
  "./AppUpdates": {}, "./MobileHomeEditor": mobileHome, "./WeeklyScheduleEditor": {}, "@/shared/config": { ROUTES: routes, ...moduleFor("src/shared/config/registration.ts", {}) },
  "@/shared/lib/format/phone": { normalizePhoneNumber: phone => phone ? "+" + phone.replace(/\D/g, "") : "" },
}, "\nexport { getSettingsPayload, accessMethodError };\n");

test("admin save never submits document URLs even with legacy settings", () => {
  const data = new FormData();
  data.set("privacy_policy_url", " /privacy?v=2 ");
  data.set("user_agreement_url", "https://legal.example.com/offer");
  data.set("personal_data_consent_url", " ");
  const payload = getSettingsPayload(data, { privacy_policy_url: "/privacy", user_agreement_url: "/offer", personal_data_consent_url: "/consent" }, null);
  for (const key of data.keys()) assert.equal(key in payload, false);
});

test("settings submit the selected city only if it changed", () => {
  const data = new FormData();
  data.set("default_city", "Махачкала");
  assert.equal(getSettingsPayload(data, { default_city: "Кизляр" }, null).default_city, "Махачкала");
  assert.equal("default_city" in getSettingsPayload(data, { default_city: "Махачкала" }, null), false);
});

test("saving unrelated settings does not rewrite an unchanged formatted phone", () => {
  const data = new FormData();
  data.set("phone", "+7 (999) 000-00-01");
  assert.equal("phone" in getSettingsPayload(data, { phone: "+7 (999) 000-00-01" }, null), false);
});

test("checkout and footer only advertise currently enabled payment methods", () => {
  const { paymentMethodsText } = moduleFor("src/entities/settings/model/paymentMethods.ts", {});
  for (const online of [true, false]) {
    for (const onDelivery of [true, false]) {
      const text = paymentMethodsText(online, onDelivery);
      assert.equal(text.includes("СБП"), online);
      assert.equal(text.includes("при получении"), onDelivery);
      assert.equal(text.includes("недоступна"), !online && !onDelivery);
    }
  }
});

test("app access settings change independently of website settings and ignore display order", () => {
  const data = new FormData();
  const options = { registration: ["sms"], login: ["sms", "phone_password"], recovery: ["sms"], required_fields: ["name"] };
  for (const channel of ["website", "app"]) {
    for (const [group, values] of Object.entries(options)) {
      for (const value of values) data.append(channel + "." + group, value);
    }
  }
  const settings = { customer_auth: { website: options, app: options } };
  assert.equal("customer_auth" in getSettingsPayload(data, settings, null), false);
  data.append("app.registration", "call");
  const auth = plain(getSettingsPayload(data, settings, null).customer_auth);
  assert.deepEqual(auth.website.registration, ["sms"]);
  assert.deepEqual(auth.app.registration, ["sms", "call"]);
  assert.deepEqual(auth.website.login.sort(), options.login.slice().sort());
});

test("mobile home preserves unchanged settings and selection order", () => {
  const before = { sections: ["catalog", "account"], collection_ids: [31, 40, 27], story_seconds: 12, show_banner: true };
  const reordered = mobileHome.move(before.collection_ids, 2, -1);
  assert.deepEqual(before.collection_ids, [31, 40, 27]);
  assert.deepEqual(reordered, [31, 27, 40]);
  assert.deepEqual(plain(mobileHome.homeChanges(before, { ...before, collection_ids: reordered })), { collection_ids: [31, 27, 40] });
  assert.deepEqual(plain(mobileHome.homeChanges(before, structuredClone(before))), {});
  assert.deepEqual(plain(mobileHome.homeChanges(before, { ...before, show_banner: false, collection_ids: [] })), { show_banner: false, collection_ids: [] });
});

test("cart shelves can be hidden separately and old servers do not show unsupported controls", () => {
  const { renderToStaticMarkup } = require("react-dom/server");
  const render = value => renderToStaticMarkup(require("react").createElement(mobileHome.MobileHomeEditor, {
    value, disabled: false, onChange() {},
  }));
  const before = { sections: ["catalog"], collection_ids: [], story_seconds: 10, shelf_limit: 12, show_banner: true,
    collections_title: "Подборки", discounts_title: "Скидки", popular_title: "Хиты" };
  assert.doesNotMatch(render(before), /Рекомендации в корзине/);
  assert.doesNotMatch(render(before), /Добавить тему/);
  const custom = { ...before, account_tiles: ["coupons", "orders"], support_topics: ["Мой чек", "Как вернуть товар"] };
  const markup = render(custom);
  assert.match(markup, /Мой чек/);
  assert.match(markup, /Добавить тему/);
  assert.ok(markup.indexOf("Выше — Купоны") >= 0 && markup.indexOf("Выше — Купоны") < markup.indexOf("Выше — Покупки"));
  assert.deepEqual(plain(mobileHome.homeChanges(custom, { ...custom, support_topics: ["Мой чек"] })), { support_topics: ["Мой чек"] });
  const active = { ...before, cart_shelf: "popular", empty_cart_shelf: "discounts",
    cart_shelf_title: "К вашему заказу", empty_cart_shelf_title: "Акции недели" };
  const after = { ...active, cart_shelf: "off" };
  assert.match(render(active), /К вашему заказу/);
  assert.match(render(after), /Акции недели/);
  assert.doesNotMatch(render(after), /К вашему заказу/);
  assert.deepEqual(plain(mobileHome.homeChanges(active, after)), { cart_shelf: "off" });
});

test("loyalty only updates a supported switch after an explicit change", () => {
  const form = new FormData();
  const current = { loyalty_program_enabled: true, promo_codes_enabled: false };
  assert.equal("loyalty_program_enabled" in getSettingsPayload(form, current, null), false);
  form.set("loyalty_program_enabled", "false");
  assert.equal("loyalty_program_enabled" in getSettingsPayload(form, {}, null), false);
  const payload = getSettingsPayload(form, current, null);
  assert.equal(payload.loyalty_program_enabled, false);
  assert.equal("promo_codes_enabled" in payload, false);
  form.set("loyalty_program_enabled", "true");
  assert.equal("loyalty_program_enabled" in getSettingsPayload(form, current, null), false);
});

test("publishing a coupon requires opt-in and unrelated edits do not change visibility", () => {
  const { createPromoCodePayload } = moduleFor("src/widgets/admin-promo-code-form/ui/AdminPromoCodeFormView.tsx", {
    "@/shared/lib/decimal-input": moduleFor("src/shared/lib/decimal-input.ts", {}),
    "@/features/offer-targets": {}, "@/shared/lib/admin-offer-time": moduleFor("src/shared/lib/admin-offer-time.ts", {}),
    "@/shared/ui/ReadySubmit": { ReadySubmit: "button" },
    "@/shared/ui/AdminSection": {}, "@/shared/lib/useFormChanges": {}, react: {}, "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": {}, "lucide-react": {}, "@/entities/admin-promo-code": {}, "@/shared/config": {},
    "@/shared/api": {}, "@/shared/api/adminClient": {},
  }, "\nexport { createPromoCodePayload };\n");
  const form = new FormData();
  assert.equal("show_in_app" in createPromoCodePayload(form), false);
  form.set("show_in_app", "on");
  assert.equal(createPromoCodePayload(form).show_in_app, true);
  assert.equal("show_in_app" in createPromoCodePayload(form, { show_in_app: true }), false);
  form.append("product_ids", "74");
  form.append("product_ids", "2");
  form.append("category_ids", "77");
  const payload = createPromoCodePayload(form, { show_in_app: true });
  assert.deepEqual(plain(payload.product_ids), [74, 2]);
  assert.deepEqual(plain(payload.category_ids), [77]);
  form.delete("show_in_app");
  assert.equal(createPromoCodePayload(form, { show_in_app: true }).show_in_app, false);
});

test("promo switch preserves the stored flag when omitted", () => {
  const form = new FormData();
  const current = { promo_codes_enabled: true };
  assert.equal("promo_codes_enabled" in getSettingsPayload(form, current, null), false);
  form.set("promo_codes_enabled", "false");
  assert.equal(getSettingsPayload(form, current, null).promo_codes_enabled, false);
});

test("admin can copy a common link and change or remove each store independently", () => {
  const before = {
    sections: ["catalog"], collection_ids: [], story_seconds: 10, shelf_limit: 12, show_banner: true,
    collections_title: "Подборки", discounts_title: "Скидки", popular_title: "Хиты",
    app_store_url: "https://apps.apple.com/ru/app/id123",
    google_play_url: "https://play.google.com/store/apps/details?id=ru.pobeda.pobeda",
  };
  const markup = require("react-dom/server").renderToStaticMarkup(require("react").createElement(mobileHome.MobileHomeEditor, {
    siteOrigin: "https://new-shop.example", value: before, disabled: false, onChange() {},
  }));
  assert.match(markup, /https:\/\/new-shop.example\/install\/app/);
  assert.match(markup, /Копировать ссылку/);
  for (const field of ["app_store_url", "google_play_url"]) {
    assert.ok(markup.includes(before[field]));
    assert.deepEqual(plain(mobileHome.homeChanges(before, { ...before, [field]: null })), { [field]: null });
  }
});

test("phone sign-in also enables registration without a second checkbox", () => {
  const data = new FormData();
  const options = { registration: ["email"], login: ["email"], recovery: ["email"], required_fields: [] };
  const settings = { customer_auth: { website: options, app: options } };
  data.set("website.registration", "email");
  data.set("website.login", "email");
  data.set("website.recovery", "email");
  data.set("app.recovery", "email");
  data.set("app.login", "phone_password");
  assert.equal(accessMethodError(data)?.field, "app.registration");
  for (const method of ["sms", "call"]) {
    data.set("app.login", method);
    assert.equal(accessMethodError(data), null);
    const auth = plain(getSettingsPayload(data, settings, null).customer_auth);
    assert.deepEqual(auth.app.login, [method]);
    assert.deepEqual(auth.app.registration, [method]);
    assert.deepEqual(auth.app.recovery, ["email"]);
    assert.deepEqual(auth.website, options);
  }
});

test("phone-only login does not require password recovery", () => {
  const data = new FormData();
  data.set("website.login", "call");
  data.set("app.login", "sms");
  assert.equal(accessMethodError(data), null);
  data.append("app.login", "phone_password");
  assert.equal(accessMethodError(data)?.field, "app.recovery");
  data.set("app.recovery", "sms");
  assert.equal(accessMethodError(data), null);
});

test("access errors identify the first incomplete group and channel", () => {
  const data = new FormData();
  for (const [channel, label] of [["website", "сайта"], ["app", "приложения"]]) {
    for (const [key, method] of [["login", "email_password"], ["registration", "email"], ["recovery", "call"]]) {
      const error = accessMethodError(data);
      assert.equal(error.field, channel + "." + key);
      assert.ok(error.message.includes(label));
      data.set(error.field, method);
    }
  }
  assert.equal(accessMethodError(data), null);
});
