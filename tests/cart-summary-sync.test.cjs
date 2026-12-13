const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function createCart(cartApi) {
  let state;
  let storeId = 1;
  const events = [];
  const imports = {
    sonner: { toast: { error() {} } },
    zustand: { create: () => build => (state = build(patch => Object.assign(state, patch), () => state)) },
    "zustand/middleware": { persist: build => build },
    "@/shared/lib/safe-storage": { safeJsonStorage() {} },
    "@/entities/delivery": { useStoreBranch: { getState: () => ({ selectedStore: { id: storeId } }) } },
    "@/entities/favorite": {},
    "../api/cartApi": { cartApi },
    "../lib/emptyCart": { emptyCartResponse: {}, emptyCartSummaryResponse: {} },
    "@/shared/lib/cart-events": { notifyCartChanged: data => events.push({ ...data }) },
    "@/shared/lib/favorite-events": {},
    "@/shared/lib/hooks": {},
    "@/shared/api": { extractErrorMessage: error => error.message },
  };
  const source = readFileSync(path.join(__dirname, "../src/entities/cart/model/cartStore.ts"), "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  vm.runInNewContext(output.outputText, {
    exports: {},
    require: name => {
      assert.ok(name in imports, name);
      return imports[name];
    },
  });
  return { state, events, changeStore: next => { storeId = next; } };
}

const full = {
  items_count: 1, total_quantity: "3", subtotal: "269.70", discount_amount: "0",
  promo_discount_amount: "0", final_price: "269.70", warnings: [], promo_code: null,
};
const discounted = {
  ...full, promo_discount_amount: "10", final_price: "259.70", promo_code: { code: "TEN" },
};

test("applying and removing a promo update both totals even if the summary request fails", async () => {
  const { state, events } = createCart({
    getSummary: async () => { throw new Error("offline"); },
    applyPromoCodeToCart: async () => ({ cart: discounted }),
    removePromoCode: async () => ({ cart: full }),
  });
  assert.equal((await state.applyPromoCode("TEN")).success, true);
  assert.equal(state.summary.final_price, "259.70");
  assert.equal(state.summary.promo_code, "TEN");
  assert.equal((await state.removePromoCode()).success, true);
  assert.equal(state.summary.final_price, "269.70");
  assert.equal(state.summary.promo_code, null);
  assert.deepEqual(events, [
    { itemsCount: 1, finalPrice: "259.70" },
    { itemsCount: 1, finalPrice: "269.70" },
  ]);
});

test("a late promo result from the previous store cannot update the cart or header", async () => {
  const { state, events, changeStore } = createCart({
    applyPromoCodeToCart: async () => ({ cart: discounted }),
    getSummary: async () => discounted,
  });
  const pending = state.applyPromoCode("TEN");
  changeStore(2);
  await pending;
  assert.equal(state.summary.final_price, undefined);
  assert.deepEqual(events, []);
});

test("summary from initial cart fetch supplies the exact amount to the header", async () => {
  const { state, events } = createCart({
    get: async () => discounted,
    getSummary: async () => ({ items_count: 1, final_price: "259.70" }),
  });
  await state.fetchCart();
  assert.deepEqual(events, [{ itemsCount: 1, finalPrice: "259.70" }]);
});
