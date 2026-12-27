const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const file = path.join(__dirname, "../src/widgets/checkout/deliveryQuote.ts");
const quoteModule = {};
vm.runInNewContext(
  ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText,
  { exports: quoteModule },
);

test("booking closes at the server deadline even if checkout stayed open", () => {
  const slot = { available: true, booking_closes_at: "2026-12-23T08:15:00+03:00" };
  const limit = Date.parse("2026-12-23T05:15:00Z");
  assert.equal(quoteModule.canBook(slot, limit - 1), true);
  assert.equal(quoteModule.canBook(slot, limit), false);
  assert.equal(quoteModule.canBook({ ...slot, available: false }, limit - 1), false);
  assert.equal(quoteModule.canBook({ available: true }, limit), true);
});

const base = {
  key: "delivery",
  attempt: 0,
  result: null,
  hasLocation: true,
  itemsTotal: 1000,
  minimum: 1000,
  isRepricing: false,
};
const state = (changes) => quoteModule.deliveryQuoteState({ ...base, ...changes });
const failed = { key: base.key, attempt: 0, error: "Расчёт недоступен" };
const outside = { key: base.key, attempt: 0, calculation: { available: false } };

test("below the minimum the checkout skips quotes, retries and zone warnings", () => {
  for (const result of [null, failed, outside]) {
    const view = state({ itemsTotal: 139.9, result });
    assert.equal(view.canCalculate, false);
    assert.equal(view.pending, false);
    assert.equal(view.error, undefined);
    assert.equal(view.outsideZone, false);
    assert.equal(view.minOrderAmount, 1000);
  }
  assert.equal(state({ itemsTotal: 1000 }).canCalculate, true);
});

test("a higher minimum applies only to the quoted address, method and amount", () => {
  const minimum = quoteModule.minimumFromError({ code: "MIN_ORDER_AMOUNT_NOT_MET", min_amount: "1200.50" }, 1000);
  assert.equal(minimum, 1200.5);
  const result = { key: base.key, attempt: 0, minimum };
  const view = state({ result });
  assert.equal(view.minOrderAmount, 1200.5);
  assert.equal(view.outsideZone, false);
  assert.equal(view.pending, false);
  assert.equal(view.error, undefined);
  assert.equal(view.calculation, undefined);
  for (const key of ["pickup", "other address", "new total"]) {
    assert.equal(state({ result, key }).minOrderAmount, 1000);
  }
  assert.equal(state({ result, attempt: 1 }).minOrderAmount, 1000);
});

test("unrelated errors and invalid minimums keep normal error handling", () => {
  const minimum = (min_amount, code = "MIN_ORDER_AMOUNT_NOT_MET") =>
    quoteModule.minimumFromError({ code, min_amount }, 1000);
  for (const invalid of [0, 1, 1000, "1000.00", "NaN", Infinity, null, [1500], {}, "bad"]) {
    assert.equal(minimum(invalid), undefined);
  }
  assert.equal(minimum("1234", "OTHER"), undefined);
  assert.equal(minimum(1000.01), 1000.01);
  assert.equal(quoteModule.minimumFromError(null, 1000), undefined);
});

test("a retry keeps the original error visible until the new quote arrives", () => {
  for (const attempt of [0, 1]) {
    const view = state({ result: failed, attempt });
    assert.equal(view.pending, attempt === 1);
    assert.equal(view.error, failed.error);
    assert.equal(view.calculation, undefined);
    assert.equal(view.outsideZone, false);
  }
  const calculation = { available: true, delivery_price: "199", min_order_amount: "1200" };
  const ready = state({
    itemsTotal: 1500,
    attempt: 1,
    result: { key: base.key, attempt: 1, calculation },
  });
  assert.equal(ready.pending, false);
  assert.equal(ready.error, undefined);
  assert.equal(ready.calculation, calculation);
  assert.equal(ready.minOrderAmount, 1200);
});

test("only an explicit unavailable result for this location can show a zone warning", () => {
  assert.equal(state({ result: outside }).outsideZone, true);
  assert.equal(state({ result: null }).outsideZone, false);
  assert.equal(state({ result: outside, attempt: 1 }).outsideZone, false);
  assert.equal(state({ result: outside, key: "different address" }).outsideZone, false);
  assert.equal(state({ result: failed, key: "pickup" }).error, undefined);
});

test("no quote is sent during cart repricing or without a location", () => {
  for (const change of [{ isRepricing: true }, { hasLocation: false }]) {
    const view = state({ ...change, result: outside });
    assert.equal(view.canCalculate, false);
    assert.equal(view.outsideZone, false);
    assert.equal(view.pending, false);
  }
});

test("Отключённые способы получения и отсутствие активных точек", () => {
  const options = { delivery: { enabled: false }, pickup: { enabled: true } };
  const methods = quoteModule.checkoutMethods;
  assert.equal(methods(options, false).available, false);
  assert.equal(methods(options, true).available, true);
  options.pickup.has_pickup_points = false;
  assert.equal(methods(options, true).available, false);
  options.delivery.enabled = true;
  const result = methods(options, true);
  assert.equal(result.available, true);
  assert.equal(result.pickup.enabled, false);
  assert.equal(options.pickup.enabled, true);
});
