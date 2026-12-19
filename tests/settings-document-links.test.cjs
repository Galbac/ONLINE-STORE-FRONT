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

const { getSettingsPayload } = moduleFor("src/widgets/admin-settings/ui/AdminSettingsView.tsx", {
  "@/shared/lib/useFormChanges": {}, "@/shared/ui/phone-input": {},
  react: {}, "react/jsx-runtime": require("react/jsx-runtime"), "lucide-react": {},
  "@/entities/admin-settings": {}, "@/shared/api": {}, "@/shared/lib/format": {}, "@/entities/settings": {},
  "./WeeklyScheduleEditor": {}, "@/shared/config": { ROUTES: routes, ...moduleFor("src/shared/config/registration.ts", {}) },
  "@/shared/lib/format/phone": { normalizePhoneNumber: phone => phone ? "+" + phone.replace(/\D/g, "") : "" },
}, "\nexport { getSettingsPayload };\n");

test("admin save never submits document URLs even with legacy settings", () => {
  const data = new FormData();
  data.set("privacy_policy_url", " /privacy?v=2 ");
  data.set("user_agreement_url", "https://legal.example.com/offer");
  data.set("personal_data_consent_url", " ");
  const payload = getSettingsPayload(data, { privacy_policy_url: "/privacy", user_agreement_url: "/offer", personal_data_consent_url: "/consent" }, null);
  for (const key of data.keys()) assert.equal(key in payload, false);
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

test("registration settings save only selected methods and ignore their display order", () => {
  const data = new FormData();
  const field = "registration_verification_methods";
  data.append(field, "sms");
  data.append(field, "call");
  assert.deepEqual(plain(getSettingsPayload(data, { [field]: ["email"] }, null)[field]), ["sms", "call"]);
  assert.equal(field in getSettingsPayload(data, { [field]: ["call", "sms"] }, null), false);
});
