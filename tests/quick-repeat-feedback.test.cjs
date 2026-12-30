const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const { createCart } = require("./cart-store-fixture.cjs");

const formatter = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/entities/order/model/formatRepeatOrderMessage.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { module: formatter, exports: formatter.exports });

function fixture(warnings = []) {
  const slots = [];
  let cursor = 0;
  let pending;
  let fail = true;
  let opened = 0;
  let notice;
  const { useCartStore, useStoreBranch, changeStore, events: notifications } = createCart({});
  const imports = {
    react: {
      useState: initial => { const index = cursor++; if (!(index in slots)) slots[index] = initial; return [slots[index], value => { slots[index] = value; }]; },
      useTransition: () => { cursor++; return [false, callback => { pending = callback(); }]; },
    },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "lucide-react": { ArrowRight: "ArrowRight", RotateCcw: "RotateCcw" },
    "@/entities/order": { ...formatter.exports, orderApi: { repeat: async () => { if (fail) throw new Error("Товары заказа закончились"); return { cart: { items: [{ id: 1 }], items_count: 1, warnings: [], final_price: "100" }, warnings }; } } },
    "@/shared/ui": { getStoredAccessToken: () => "test-token" },
    "@/entities/cart": { useCartStore },
    "@/entities/delivery": { useStoreBranch },
    "@/shared/lib/format": { toPriceFormat: value => String(value) },
    "@/widgets/cart-drawer": { openCartDrawer: (_, message) => { opened++; notice = message; } },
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
    recover: () => { fail = false; }, notifications, changeStore,
    get opened() { return opened; },
    get notice() { return notice; },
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
  assert.deepEqual(f.notifications, [{ itemsCount: 1, finalPrice: "100" }]);
  assert.equal(f.notice, undefined);
});

test("a repeat completed after changing stores leaves the new cart untouched", async () => {
  const f = fixture();
  f.recover();
  const action = f.click();
  f.changeStore(2);
  await action;
  assert.equal(f.opened, 0);
  assert.deepEqual(f.notifications, []);
});

test("partial repeat shows unavailable items, reasons and current quantities in the drawer", async () => {
  const f = fixture([
    { product_name: "Молоко", reason: "Товар сейчас недоступен" },
    { product_name: "Яблоки", reason: "Недостаточно остатка", requested_quantity: "1.5", added_quantity: "0.125" },
  ]);
  f.recover();
  await f.click();
  assert.equal(f.opened, 1);
  assert.match(f.notice, /Молоко — Товар сейчас недоступен/);
  assert.match(f.notice, /Яблоки — Недостаточно остатка \(добавлено 0,125 из 1,5\)/);
});

test("complete repeat preserves the API confirmation once", () => {
  const message = "Заказ добавлен в корзину";
  assert.equal(formatter.exports.formatRepeatOrderMessage({ message, warnings: [] }), message);
});

test("repeating a weighed order shows the step and both amounts with units", () => {
  const text = formatter.exports.formatRepeatOrderMessage({
    warnings: [{
      product_name: "Мандарины", unit: "кг", added_quantity: "1.400",
      requested_quantity: "1.450", reason: "Шаг заказа — 0,1 кг",
    }],
  });
  assert.match(text, /Шаг заказа — 0,1 кг \(добавлено 1,4 кг из 1,45 кг\)/);
});
