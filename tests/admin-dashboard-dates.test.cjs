const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

test("recent orders distinguish a loading list, failed list, verified empty list and loaded data", () => {
  const { renderToStaticMarkup } = require("react-dom/server");
  const source = readFileSync(path.join(__dirname, "../src/widgets/admin-dashboard/ui/AdminDashboardView.tsx"), "utf8");
  const exports = {};
  const imports = {
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { default: "a" },
    "@/shared/config": { ROUTES: { ADMIN_ORDERS: "/admin/orders" } },
    "@/shared/ui": { OrderStatusBadge: () => null },
    "@/shared/lib/format": { toPriceFormat: value => value + " ₽" },
  };
  vm.runInNewContext(ts.transpileModule(source + "\nexport { RecentOrdersWidget };", {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, require: name => imports[name] || {} });
  const render = (orders, loading = false) => renderToStaticMarkup(exports.RecentOrdersWidget({
    orders, loading, newOrdersCount: 0, periodLabel: "Сегодня",
  }));
  assert.match(render([], true), /Загрузка заказов/);
  assert.match(render([{ id: 8, order_number: "A-8", final_price: "99.90" }], true), /#A-8/);
  assert.match(render(null), /Не удалось загрузить заказы/);
  assert.doesNotMatch(render(null), /Нет доступных заказов/);
  assert.match(render([]), /Нет доступных заказов/);
  assert.match(render([{ id: 8, order_number: "A-8", final_price: "99.90" }]), /#A-8/);
});

const moduleResult = { exports: {} };
vm.runInNewContext(ts.transpileModule(readFileSync(path.join(__dirname, "../src/widgets/admin-dashboard/lib/useDashboardFilters.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, {
  module: moduleResult, exports: moduleResult.exports,
  require: name => { assert.equal(name, "react"); return {}; },
});

test("sales dates and month labels do not shift with the administrator timezone", () => {
  const previous = process.env.TZ;
  try {
    for (const zone of ["UTC", "Europe/Moscow", "America/Los_Angeles", "Pacific/Honolulu", "Pacific/Kiritimati"]) {
      process.env.TZ = zone;
      assert.equal(moduleResult.exports.formatSalesTimelineDate("2026-01-01", "day"), "1 янв", zone);
      assert.equal(moduleResult.exports.formatSalesTimelineDate("2026-03-01", "day"), "1 мар", zone);
      const month = moduleResult.exports.formatSalesTimelineDate("2026-01-01", "month");
      assert.match(month, /янв/);
      assert.match(month, /2026/);
    }
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test("an invalid calendar label is preserved instead of throwing during chart rendering", () => {
  assert.equal(moduleResult.exports.formatSalesTimelineDate("invalid-date", "day"), "invalid-date");
});

test("quantities retain meaningful thousandths and order counts use Russian forms", () => {
  const { formatDashboardQuantity, formatOrderCount } = moduleResult.exports;
  assert.equal(formatDashboardQuantity("2.000"), "2");
  assert.equal(formatDashboardQuantity("2.500"), "2,5");
  assert.equal(formatDashboardQuantity("0.001"), "0,001");
  assert.equal(formatDashboardQuantity("0.000"), "0");
  assert.equal(formatDashboardQuantity(""), "—");
  assert.equal(formatDashboardQuantity("invalid"), "—");
  assert.deepEqual([0, 1, 2, 5, 11, 14, 21, 22].map(formatOrderCount),
    ["0 заказов", "1 заказ", "2 заказа", "5 заказов", "11 заказов", "14 заказов", "21 заказ", "22 заказа"]);
});

test("new order counter includes the legacy created status used by stored orders", () => {
  assert.equal(moduleResult.exports.getNewOrdersCount([
    { status: "created", count: 14 }, { status: "new", count: 2 },
    { status: "confirmed", count: 9 }, { status: "cancelled", count: 3 },
  ]), 16);
  assert.equal(moduleResult.exports.getNewOrdersCount([{ status: "created", count: 14 }]), 14);
  assert.equal(moduleResult.exports.getNewOrdersCount([]), 0);
});
