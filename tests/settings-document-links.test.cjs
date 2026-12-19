const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const routes = { PRIVACY: "/privacy", OFFER: "/offer", PERSONAL_DATA_CONSENT: "/personal-data-consent" };
const moduleFor = (file, imports, extra = "") => {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, "..", file), "utf8") + extra, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText, { module, exports: module.exports, require: name => { assert.ok(name in imports, name); return imports[name]; }, URL });
  return module.exports;
};
const { getLegalDocumentLinks } = moduleFor("src/entities/settings/lib/legalDocumentLinks.ts", { "@/shared/config": { ROUTES: routes } });
const plain = object => JSON.parse(JSON.stringify(object));

test("document links use default routes until public settings are available", () => {
  assert.deepEqual(plain(getLegalDocumentLinks(null)), { privacyHref: "/privacy", offerHref: "/offer", personalDataConsentHref: "/personal-data-consent" });
});

test("all configured links and versions are preserved", () => {
  assert.deepEqual(plain(getLegalDocumentLinks({ privacy_policy_url: "/privacy?v=2", user_agreement_url: "https://legal.example.com/offer", personal_data_consent_url: "/consent?v=3" })), {
    privacyHref: "/privacy?v=2", offerHref: "https://legal.example.com/offer", personalDataConsentHref: "/consent?v=3",
  });
});

test("relative document paths resolve from site root on nested customer pages", () => {
  assert.equal(getLegalDocumentLinks({ privacy_policy_url: "documents/privacy" }).privacyHref, "/documents/privacy");
});

for (const value of ["javascript:alert(1)", "data:text/html,test", "//example.com/doc", "/pri\nvacy", "/privacy\\evil", "https://user:password@example.com/doc"]) {
  test("legacy unsafe document URL falls back safely: " + JSON.stringify(value), () => {
    assert.equal(getLegalDocumentLinks({ privacy_policy_url: value }).privacyHref, "/privacy");
  });
}

const { getSettingsPayload } = moduleFor("src/widgets/admin-settings/ui/AdminSettingsView.tsx", {
  "@/shared/lib/useFormChanges": {},
  react: {}, "react/jsx-runtime": require("react/jsx-runtime"), "lucide-react": {},
  "@/entities/admin-settings": {}, "@/shared/api": {}, "@/shared/lib/format": {}, "@/entities/settings": {},
  "./WeeklyScheduleEditor": {}, "@/shared/config": { ROUTES: routes },
  "@/shared/lib/format/phone": { normalizePhoneNumber: phone => phone ? "+" + phone.replace(/\D/g, "") : "" },
}, "\nexport { getSettingsPayload };\n");

test("admin save includes all three changed document URLs, including clearing a URL", () => {
  const data = new FormData();
  data.set("privacy_policy_url", " /privacy?v=2 ");
  data.set("user_agreement_url", "https://legal.example.com/offer");
  data.set("personal_data_consent_url", " ");
  const payload = getSettingsPayload(data, { privacy_policy_url: "/privacy", user_agreement_url: "/offer", personal_data_consent_url: "/consent" }, null);
  assert.equal(payload.privacy_policy_url, "/privacy?v=2");
  assert.equal(payload.user_agreement_url, "https://legal.example.com/offer");
  assert.equal(payload.personal_data_consent_url, null);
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
