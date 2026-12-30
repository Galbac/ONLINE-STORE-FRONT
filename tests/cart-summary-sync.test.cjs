const assert = require("node:assert/strict");
const test = require("node:test");
const { createCart } = require("./cart-store-fixture.cjs");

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

test("an older summary cannot overwrite the totals from the cart response", async () => {
  const { state, events } = createCart({
    get: async () => discounted,
    getSummary: async () => full,
    addItem: async () => ({ cart: discounted }),
    updateItem: async () => ({ cart: discounted }),
    deleteItem: async () => ({ cart: discounted }),
    clear: async () => ({ cart: { ...full, items_count: 0, final_price: "0" } }),
  });
  await state.fetchCart();
  await state.addItem({ product_id: 1, quantity: 1 });
  await state.updateQuantity(1, 2);
  await state.removeItem(1);
  await state.clearCart();
  assert.deepEqual(events, [
    ...Array(4).fill({ itemsCount: 1, finalPrice: "259.70" }),
    { itemsCount: 0, finalPrice: "0" },
  ]);
  assert.equal(state.summary.final_price, state.cart.final_price);
});

test("summary from initial cart fetch supplies the exact amount to the header", async () => {
  const { state, events } = createCart({
    get: async () => discounted,
    getSummary: async () => ({ items_count: 1, final_price: "259.70" }),
  });
  await state.fetchCart();
  assert.deepEqual(events, [{ itemsCount: 1, finalPrice: "259.70" }]);
});

test("the last cart read wins even if a previous response arrives later", async () => {
  const reads = [];
  const { state, events } = createCart({
    get: () => new Promise(resolve => reads.push(resolve)),
  });
  const first = state.fetchCart();
  const second = state.fetchCart();
  reads[1](discounted);
  await second;
  reads[0](full);
  await first;
  assert.equal(state.cart, discounted);
  assert.equal(state.summary.final_price, "259.70");
  assert.equal(state.isLoading, false);
  assert.deepEqual(events, [{ itemsCount: 1, finalPrice: "259.70" }]);
});

test("adding a product during the initial read keeps the mutation result", async () => {
  let finish;
  const { state, events } = createCart({
    get: () => new Promise(resolve => { finish = resolve; }),
    addItem: async () => ({ cart: discounted }),
  });
  const read = state.fetchCart();
  assert.equal(await state.addItem({ product_id: 7, quantity: 3 }), true);
  finish(full);
  await read;
  assert.equal(state.cart, discounted);
  assert.equal(state.isLoading, false);
  assert.deepEqual(events, [{ itemsCount: 1, finalPrice: "259.70" }]);
});

test("an external cart update replaces totals without another summary request", async () => {
  const { state, events } = createCart({ get: async () => full });
  const read = state.fetchCart();
  state.setCart(discounted);
  await read;
  assert.equal(state.cart, discounted);
  assert.equal(state.isLoading, false);
  assert.equal(state.summary.promo_code, "TEN");
  assert.deepEqual(events, [{ itemsCount: 1, finalPrice: "259.70" }]);
});

test("overlapping cart writes recheck server state before publishing an outdated snapshot", async () => {
  const both = { ...full, items_count: 2, final_price: "369.70" };
  const writes = [];
  let reads = 0;
  const { state, events } = createCart({
    get: async () => { reads++; return both; },
    addItem: () => new Promise(resolve => writes.push(resolve)),
  });
  const first = state.addItem({ product_id: 1, quantity: 1 });
  const second = state.addItem({ product_id: 2, quantity: 1 });
  writes[1]({ cart: both });
  await second;
  writes[0]({ cart: full });
  await first;
  assert.equal(reads, 1);
  assert.equal(state.cart, both);
  assert.equal(state.summary.final_price, "369.70");
  assert.equal(state.isLoading, false);
  assert.ok(events.every(event => event.itemsCount === 2));
});

test("a delayed write cannot overwrite another store's cart or request its contents", async () => {
  let complete;
  let reads = 0;
  const { state, events, changeStore } = createCart({
    get: async () => { reads++; return full; },
    addItem: () => new Promise(resolve => { complete = resolve; }),
  });
  const other = state.addItem({ product_id: 1, quantity: 1 });
  changeStore(2);
  state.setCart(discounted);
  complete({ cart: full });
  await other;
  assert.equal(state.cart, discounted);
  assert.equal(reads, 0);
  assert.deepEqual(events, [{ itemsCount: 1, finalPrice: "259.70" }]);
});


test("only a confirmed fresh read of the selected store covers live events", async () => {
  let fail = false;
  const { state, changeStore } = createCart({ get: async () => {
    if (fail) throw new Error("offline");
    return full;
  } });
  const first = state.fetchCart(true);
  assert.equal(state.readVersion, 1);
  assert.equal(state.confirmedFreshRead, 0);
  await first;
  assert.equal(state.confirmedFreshRead, 1);
  await state.fetchCart();
  assert.equal(state.confirmedFreshRead, 1);
  const beforeSwitch = state.fetchCart(true);
  changeStore(9);
  await beforeSwitch;
  assert.equal(state.confirmedFreshRead, 1);
  fail = true;
  await state.fetchCart(true);
  assert.equal(state.confirmedFreshRead, 1);
  assert.equal(state.readVersion, 4);
});


test("a checkout invalidation during a read keeps submission locked until the latest cart arrives", async () => {
  const reads = [];
  const { state, events } = createCart({
    get: (token, store, fresh) => new Promise(resolve => { reads.push({ resolve, fresh }); }),
  });
  const pending = state.fetchCart(true);
  state.invalidatePendingRead();
  state.invalidatePendingRead();
  reads[0].resolve(discounted);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads.length, 2);
  assert.equal(reads[1].fresh, true);
  assert.equal(state.isLoading, true);
  assert.deepEqual(events, []);
  reads[1].resolve(full);
  await pending;
  assert.equal(state.isLoading, false);
  assert.equal(state.confirmedFreshRead, 2);
  assert.deepEqual(events, [{ itemsCount: 1, finalPrice: "269.70" }]);
});
