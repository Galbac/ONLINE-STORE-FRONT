const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const { createCart } = require("./cart-store-fixture.cjs");

const stock = {};
const file = path.join(__dirname, "../src/widgets/checkout/stockIssues.ts");
vm.runInNewContext(ts.transpileModule(readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: stock });

const line = Object.freeze({
  id: 8, product_id: 7, quantity: "3.000", unit: "кг", stock_quantity: "3.000",
  min_quantity: "1.000", quantity_step: "0.100", is_available: true,
});

test("stock issues distinguish sold-out lines from an empty cart and leave other products alone", () => {
  const sold = { ...line, id: 9, product_id: 12, is_available: false };
  assert.equal(stock.checkoutStockIssues([]).length, 0);
  assert.equal(stock.checkoutStockIssues([line]).length, 0);
  const issues = stock.checkoutStockIssues([line, sold]);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].item, sold);
  assert.equal(issues[0].available, 0);
  assert.equal(issues[0].suggested, null);
});

test("a 409 takes precedence over an older cart and never changes the quantity automatically", () => {
  for (const [available, suggested] of [[1, 1], ["1.252", 1.2], [0.9, null], [0, null], [null, null]]) {
    const [issue] = stock.checkoutStockIssues([line], [{ product_id: 7, available_quantity: available }]);
    assert.equal(issue.suggested, suggested);
    assert.equal(line.quantity, "3.000");
  }
});

test("a fresh cart without a 409 also blocks an excess quantity until resolved", () => {
  const partial = { ...line, stock_quantity: "1.999" };
  const [issue] = stock.checkoutStockIssues([partial]);
  assert.equal(issue.available, 1.999);
  assert.equal(issue.suggested, 1.9);
  assert.equal(stock.checkoutStockIssues([{ ...partial, quantity: "1.9" }]).length, 0);
});

test("weighted suggestions respect both server step origins and thousandths", () => {
  for (const [available, expected] of [["0.300", 0.201], ["0.400", 0.4], ["0.001", 0.001]]) {
    const [issue] = stock.checkoutStockIssues([{ ...line, stock_quantity: available, min_quantity: "0.001", quantity_step: "0.2" }]);
    assert.equal(issue.suggested, expected);
  }
});

test("checkout requests fresh stock and ignores a late refresh after the customer edits the cart", async () => {
  let finish;
  const { state } = createCart({
    get: (token, storeId, fresh) => {
      assert.equal(storeId, 1);
      assert.equal(fresh, true);
      return new Promise(resolve => { finish = resolve; });
    },
  });
  const read = state.fetchCart(true);
  const updated = { items: [], items_count: 0, warnings: [] };
  state.setCart(updated);
  finish({ items: [line], items_count: 1, warnings: [] });
  await read;
  assert.equal(state.cart, updated);
});
