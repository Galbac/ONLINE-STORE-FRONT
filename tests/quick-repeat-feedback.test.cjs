const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function fixture() {
  const slots = [];
  let cursor = 0;
  let pending;
  let fail = true;
  let opened = 0;
  const notifications = [];
  const imports = {
    react: {
      useState: initial => { const index = cursor++; if (!(index in slots)) slots[index] = initial; return [slots[index], value => { slots[index] = value; }]; },
      useTransition: () => { cursor++; return [false, callback => { pending = callback(); }]; },
    },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "lucide-react": { ArrowRight: "ArrowRight", RotateCcw: "RotateCcw" },
    "@/entities/order": { orderApi: { repeatProfile: async () => { if (fail) throw new Error("Товары заказа закончились"); return { cart: { items: [{ id: 1 }] }, warnings: [] }; } } },
    "@/shared/ui": { getStoredAccessToken: () => "test-token" },
    "@/shared/lib/cart-events": { notifyCartChanged: detail => notifications.push(detail) },
    "@/shared/lib/format": { toPriceFormat: value => String(value) },
    "@/widgets/cart-drawer": { openCartDrawer: () => { opened++; } },
    "@/shared/api": { extractErrorMessage: error => error.message },
  };
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/widgets/home/ui/QuickRepeatOrderBanner.tsx"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText, { module, exports: module.exports, require: name => { assert.ok(name in imports, name); return imports[name]; }, window: {}, navigator: {} });
  function flatten(node) {
    if (!node || typeof node !== "object") return [];
    return [node, ...(Array.isArray(node.props?.children) ? node.props.children : [node.props?.children]).flatMap(flatten)];
  }
  const render = () => { cursor = 0; return flatten(module.exports.QuickRepeatOrderBanner({ lastOrder: { id: 2, order_number: "TEST-2", final_price: "100", created_at: "2026-12-05T00:00:00Z" } })); };
  return {
    alert: () => render().find(node => node.props?.role === "alert")?.props.children,
    click: async () => { render().find(node => node.type === "button").props.onClick({ currentTarget: {} }); await pending; },
    recover: () => { fail = false; }, notifications,
    get opened() { return opened; },
  };
}

test("failed repeat displays backend error and does not open an empty cart", async () => {
  const f = fixture();
  await f.click();
  assert.equal(f.alert(), "Товары заказа закончились");
  assert.equal(f.opened, 0);
  assert.equal(f.notifications.length, 0);
});

test("successful retry clears previous error and opens the refreshed cart", async () => {
  const f = fixture();
  await f.click();
  f.recover();
  await f.click();
  assert.equal(f.alert(), undefined);
  assert.equal(f.opened, 1);
  assert.equal(f.notifications[0].itemsCount, 1);
});
