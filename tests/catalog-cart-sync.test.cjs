const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const { createCart } = require("./cart-store-fixture.cjs");

const stock = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/entities/cart/lib/stockLimit.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: stock });

function fixture(quantity = 3, quantityOptions = {}, stockQuantity) {
  const notices = [];
  const calls = [];
  const errors = [];
  let reject = false;
  let task;
  const response = next => {
    if (reject) throw new Error("Stock limit");
    const cart = { items: next ? [{ id: 41, product_id: 7, quantity: String(next), stock_quantity: stockQuantity }] : [], items_count: next ? 1 : 0, warnings: [] };
    return { cart };
  };
  const cartApi = {
    addItem: async params => { calls.push(["add", params]); return response((Number(state.cart.items[0]?.quantity) || 0) + Number(params.quantity)); },
    updateItem: async (id, params) => { calls.push(["update", id, params]); return response(params.quantity); },
    deleteItem: async id => { calls.push(["delete", id]); return response(0); },
  };
  const { state, useCartStore, useStoreBranch, changeStore } = createCart(cartApi);
  state.cart = response(quantity).cart;
  const component = (detail = false) => {
    const slots = [];
    let cursor = 0;
    const effects = [];
    const react = {
      useId: () => "stock-limit",
      useState: initial => {
        const index = cursor++;
        if (!(index in slots)) slots[index] = initial;
        return [slots[index], value => { slots[index] = value; }];
      },
      useTransition: () => { cursor++; return [false, callback => { task = callback(); }]; },
      useEffect: (effect, deps) => {
        const index = cursor++;
        if (!slots[index] || deps.some((value, i) => value !== slots[index][i])) {
          slots[index] = deps;
          effects.push(effect);
        }
      },
    };
    const imports = {
      react, "react/jsx-runtime": require("react/jsx-runtime"),
      sonner: { toast: { success() {}, error: message => errors.push(message), info: message => notices.push(message) } },
      "lucide-react": { Heart: "Heart", Minus: "Minus", Plus: "Plus", ShoppingCart: "ShoppingCart" },
      "@/shared/api": { extractErrorMessage: error => error.message },
      "@/entities/cart": { cartApi, useCartStore, useCartHydrated: useCartStore, StockLimitNotice: "notice", ...stock },
      "@/entities/delivery": { useStoreBranch },
      "@/entities/favorite": { useFavoritesHydrated: () => false, useFavoritesStore: () => () => {} },
      "@/features/catalog-product-actions": {},
      "@/shared/lib/format": { toPriceFormat: String },
      "next/link": { default: "a" },
      "@/shared/config": { ROUTES: { CART: "/cart" }, cn: (...classes) => classes.filter(Boolean).join(" ") },
      "@/shared/ui": { getStoredAccessToken: () => "test-token", getStoredRefreshToken: () => null },
    };
    const module = { exports: {} };
    const file = detail ? "product-purchase-actions/ui/ProductPurchaseActions" : "catalog-product-actions/ui/CatalogProductActions";
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/features/" + file + ".tsx"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
    }).outputText, {
      module, exports: module.exports,
      require: name => { assert.ok(name in imports, name); return imports[name]; },
      window: {}, navigator: {},
    });
    const render = () => {
      cursor = 0;
      const props = { initialInCart: quantity > 0, productId: 7, productName: "Товар", unit: "шт", ...quantityOptions };
      const tree = detail
        ? module.exports.ProductPurchaseActions({ ...props, isAvailable: true, stockQuantity, price: "139.90" })
        : module.exports.CatalogCartButton(props);
      while (effects.length) effects.shift()();
      return tree;
    };
    const settled = () => { render(); return render(); };
    const controls = () => detail ? settled().props.children[1].props.children[1].props.children : null;
    const stepper = () => detail ? controls()[0] : settled();
    return {
      render: settled,
      controls,
      quantity: () => {
        const tree = stepper();
        return tree.type === "button" ? 0 : Number(tree.props.children[1].props.children[0].replace(",", "."));
      },
      click: async direction => {
        const tree = stepper();
        const button = direction === "add" ? controls()[1] : tree.type === "button" ? tree : tree.props.children[direction === "minus" ? 0 : 2];
        button.props.onClick();
        await task;
        settled();
      },
    };
  };
  return { component, state, calls, errors, notices, reject: () => { reject = true; }, switchStore: () => { changeStore(2); state.cart = response(0).cart; } };
}

test("catalog restores actual persisted quantity and decrements the existing cart line", async () => {
  const f = fixture(3);
  const card = f.component();
  assert.equal(card.quantity(), 3);
  await card.click("minus");
  assert.equal(card.quantity(), 2);
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls)), [["update", 41, { quantity: 2 }]]);
});

test("decrementing the last unit deletes the backend cart line", async () => {
  const f = fixture(1);
  const card = f.component();
  await card.click("minus");
  assert.deepEqual(f.calls, [["delete", 41]]);
  assert.equal(card.quantity(), 0);
  assert.equal(f.state.cart.items.length, 0);
});

test("catalog and quick view share quantity after add, increment and remove", async () => {
  const f = fixture(0);
  const card = f.component();
  const quickView = f.component();
  await card.click("plus");
  assert.equal(quickView.quantity(), 1);
  await quickView.click("plus");
  assert.equal(card.quantity(), 2);
  await card.click("minus");
  await quickView.click("minus");
  assert.equal(card.quantity(), 0);
});

test("a rejected stock increment rolls back both visible instances", async () => {
  const f = fixture(5);
  const card = f.component();
  const quickView = f.component();
  f.reject();
  await card.click("plus");
  assert.equal(card.quantity(), 5);
  assert.equal(quickView.quantity(), 5);
  assert.deepEqual(f.errors, ["Stock limit"]);
});

test("a response from the previous store cannot overwrite the newly selected store cart", async () => {
  const f = fixture(3);
  const card = f.component();
  const pending = card.click("plus");
  f.switchStore();
  await pending;
  assert.equal(f.state.cart.items.length, 0);
  assert.equal(card.quantity(), 0);
});


test("decrement preserves the smallest valid weighted remainder", async () => {
  const f = fixture(0.101, { minQuantity: "0.001", quantityStep: "0.1" });
  const card = f.component();
  await card.click("minus");
  assert.equal(card.quantity(), 0.001);
  assert.equal(f.calls[0][0], "update");
});

test("decrementing below configured minimum removes the item instead of sending invalid quantity", async () => {
  const f = fixture(3, { minQuantity: "3", quantityStep: "1" });
  const card = f.component();
  await card.click("minus");
  assert.equal(card.quantity(), 0);
  assert.deepEqual(f.calls, [["delete", 41]]);
});

test("quantity controls wait for the initial cart fetch before allowing mutations", () => {
  const f = fixture(3);
  f.state.isLoading = true;
  const tree = f.component().render();
  assert.equal(tree.props.children[0].props.disabled, true);
  assert.equal(tree.props.children[2].props.disabled, true);
});

test("the last available step explains the limit without sending a mutation and clears on decrease", async () => {
  const f = fixture(3, { unit: "кг", quantityStep: "0.100", minQuantity: "1.000" }, "3.000");
  const card = f.component();
  const plus = () => card.render().props.children[2];
  assert.equal(plus().props.disabled, true);
  const notice = card.render().props.children[3];
  assert.equal(plus().props["aria-describedby"], notice.props.id);
  assert.equal(notice.props.children, "В корзине весь остаток магазина");
  await card.click("plus");
  assert.equal(f.calls.length, 0);
  assert.deepEqual(f.notices, []);
  await card.click("minus");
  assert.equal(card.quantity(), 2.9);
  assert.equal(plus().props.disabled, false);
  await card.click("plus");
  assert.equal(card.quantity(), 3);
  assert.equal(plus().props.disabled, true);
});

test("stock messages handle small weighted steps, partial remainders and unavailable stock data", () => {
  assert.equal(stock.getStockLimit(0.1, 0.2, "0.300", "кг"), null);
  assert.equal(stock.getStockLimit(3, 0.1, "3.000", "кг").label, "В корзине весь остаток магазина");
  assert.equal(stock.getStockLimit(3, 0.1, "3.050", "кг").atStock, false);
  assert.match(stock.getStockLimit(3, 0.1, "3.050", "кг").label, /3,05 кг.*0,1 кг/);
  assert.equal(stock.getStockLimit(1, 1, "1.000", "шт").label, "В корзине весь остаток магазина");
  assert.equal(stock.getStockLimit(1, 1, undefined, "шт"), null);
});


test("product page changes the existing cart line by 100 g and stops at store stock", async () => {
  const f = fixture(2.9, { unit: "кг", quantityStep: "0.100", minQuantity: "1.000" }, "3.000");
  const detail = f.component(true);
  const card = f.component();
  assert.equal(detail.quantity(), 2.9);
  assert.equal(detail.controls()[1].props.href, "/cart");
  await detail.click("plus");
  assert.equal(detail.quantity(), 3);
  assert.equal(card.quantity(), 3);
  assert.equal(detail.controls()[0].props.children[2].props.disabled, true);
  await detail.click("plus");
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls)), [["update", 41, { quantity: 3 }]]);
  assert.deepEqual(f.notices, []);
  await detail.click("minus");
  assert.equal(card.quantity(), 2.9);
});

test("product page adds the initial minimum once, then edits or removes that line", async () => {
  const f = fixture(0, { unit: "кг", quantityStep: "0.100", minQuantity: "1.000" }, "3.000");
  const detail = f.component(true);
  assert.equal(detail.quantity(), 1);
  await detail.click("plus");
  assert.equal(f.calls.length, 0);
  await detail.click("add");
  assert.equal(detail.quantity(), 1.1);
  await detail.click("minus");
  await detail.click("minus");
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls)), [
    ["add", { product_id: 7, quantity: 1.1 }],
    ["update", 41, { quantity: 1 }],
    ["delete", 41],
  ]);
  assert.equal(detail.quantity(), 1);
});

test("after a stock drop, minus selects a valid store quantity in catalog and product details", async () => {
  for (const detail of [false, true]) {
    const f = fixture(3, { quantityStep: "1", minQuantity: "1" }, "1.000");
    const card = f.component(detail);
    await card.click("minus");
    assert.equal(card.quantity(), 1);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0][2].quantity, 1);
  }
});

test("decrease respects the minimum and step even with a partial remainder", () => {
  assert.equal(stock.getDecreasedQuantity(1.15, 0.1, 0.15, "0.599"), 0.55);
  assert.equal(stock.getDecreasedQuantity(1.15, 0.1, 0.15, "0.140"), 0);
  assert.equal(stock.getDecreasedQuantity(1.15, 0.1, 0.15, null), 1.05);
});
