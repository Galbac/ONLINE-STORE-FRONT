const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function fixture(edit) {
  const states = [], calls = [];
  let cursor = 0, changes = 0;
  function useState(initial) {
    const i = cursor++;
    if (!(i in states)) states.push(typeof initial === "function" ? initial() : initial);
    return [states[i], value => { states[i] = value; }];
  }
  const save = async (...args) => { calls.push(args); throw new Error("Код занят"); };
  const dates = {};
  const dateSource = fs.readFileSync(path.join(__dirname, "../src/shared/lib/admin-offer-time.ts"), "utf8");
  vm.runInNewContext(ts.transpileModule(dateSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports: dates });
  const imports = {
    "@/shared/lib/decimal-input": {},
    "@/features/offer-targets": {}, "@/shared/lib/admin-offer-time": dates,
    "@/shared/ui/AdminSection": {}, react: { useState }, "react/jsx-runtime": require("react/jsx-runtime"),
    "@/shared/ui/ReadySubmit": { ReadySubmit: "button" },
    "@/shared/lib/useFormChanges": { useFormChanges: () => ({
      bindings: { onChange: () => { changes++; } }, changed: true, submit: handler => handler,
    }) },
    "next/link": {}, "lucide-react": {}, "@/shared/config": { ROUTES: {} },
    "@/entities/admin-promo-code": { adminPromoCodeApi: { create: save, update: save } },
    "@/shared/api": { getAdminErrorMessage: error => error.message },
    "@/shared/api/adminClient": { AdminApiError: class extends Error {} },
  };
  const mod = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, "../src/widgets/admin-promo-code-form/ui/AdminPromoCodeFormView.tsx"), "utf8");
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText, {
    module: mod, exports: mod.exports, require: name => { assert.ok(name in imports, name); return imports[name]; },
    FormData: class { constructor(form) { return form; } },
  });
  const data = new FormData();
  data.set("code", "APPLE");
  data.set("discount_type", "percent");
  data.set("discount_value", "101");
  const render = () => {
    cursor = 0;
    const props = { promoCode: edit ? { id: 9, code: "APPLE" } : undefined };
    const children = mod.exports.AdminPromoCodeFormView(props).props.children;
    return { error: children.find(child => child?.props?.tone === "error")?.props.children,
      form: children.find(child => child?.type === "form").props };
  };
  const event = { preventDefault() {}, currentTarget: data };
  return {
    calls, get changes() { return changes; }, error: () => render().error,
    change(name, value) { data.set(name, value); render().form.onChange(event); },
    submit: () => render().form.onSubmit(event),
  };
}

test("coupon validation follows corrected code, dates and discount type in order", async () => {
  const f = fixture(false);
  f.change("code", "A ");
  f.change("starts_at", "2027-01-05T00:00");
  f.change("ends_at", "2027-01-05T00:00");
  await f.submit();
  assert.match(f.error(), /Код/);
  f.change("code", "AB");
  assert.match(f.error(), /Дата/);
  f.change("ends_at", "2027-01-06T00:00");
  assert.match(f.error(), /100%/);
  f.change("discount_type", "fixed_amount");
  assert.equal(f.error(), undefined);
  assert.equal(f.calls.length, 0);
});

for (const edit of [false, true]) {
  test(`promo ${edit ? "editing" : "creation"} revalidates corrected fields without erasing server errors`, async () => {
    const f = fixture(edit);
    await f.submit();
    assert.match(f.error(), /100%/);
    f.change("name", "Яблоки");
    assert.match(f.error(), /100%/);
    f.change("discount_value", "10.00");
    assert.equal(f.error(), undefined);
    assert.equal(f.changes, 2);
    assert.equal(f.calls.length, 0);
    await f.submit();
    f.change("description", "Описание");
    assert.equal(f.error(), "Код занят");
    assert.equal(f.calls.length, 1);
  });
}
