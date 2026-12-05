const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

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

test("new order counter includes the legacy created status used by stored orders", () => {
  assert.equal(moduleResult.exports.getNewOrdersCount([
    { status: "created", count: 14 }, { status: "new", count: 2 },
    { status: "confirmed", count: 9 }, { status: "cancelled", count: 3 },
  ]), 16);
  assert.equal(moduleResult.exports.getNewOrdersCount([{ status: "created", count: 14 }]), 14);
  assert.equal(moduleResult.exports.getNewOrdersCount([]), 0);
});
