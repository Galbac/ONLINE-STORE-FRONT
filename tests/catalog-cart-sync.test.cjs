const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function fixture(quantity = 3, quantityOptions = {}) {
  const state = { cart: { items: quantity ? [{ id: 41, product_id: 7, quantity: String(quantity) }] : [], items_count: quantity ? 1 : 0 }, isLoading: false };
  const calls = [];
  const errors = [];
  let selectedStoreId = 1;
  let reject = false;
  let task;
  const useCartStore = selector => selector(state);
  useCartStore.setState = patch => Object.assign(state, patch);
  const useStoreBranch = selector => selector({ selectedStore: { id: selectedStoreId } });
  useStoreBranch.getState = () => ({ selectedStore: { id: selectedStoreId } });
  const response = next => {
    if (reject) throw new Error("Stock limit");
    const cart = { items: next ? [{ id: 41, product_id: 7, quantity: String(next) }] : [], items_count: next ? 1 : 0 };
    return { cart };
  };
  const cartApi = {
    addItem: async params => { calls.push(["add", params]); return response((Number(state.cart.items[0]?.quantity) || 0) + Number(params.quantity)); },
    updateItem: async (id, params) => { calls.push(["update", id, params]); return response(params.quantity); },
    deleteItem: async id => { calls.push(["delete", id]); return response(0); },
  };
  const component = () => {
    const slots = [];
    let cursor = 0;
    const effects = [];
    const react = {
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
      sonner: { toast: { error: message => errors.push(message) } },
      "lucide-react": { Heart: "Heart", Minus: "Minus", Plus: "Plus", ShoppingCart: "ShoppingCart" },
      "@/shared/api": { extractErrorMessage: error => error.message },
      "@/entities/cart": { cartApi, useCartStore },
      "@/entities/delivery": { useStoreBranch },
      "@/entities/favorite": {},
      "@/shared/config": { cn: (...classes) => classes.filter(Boolean).join(" ") },
      "@/shared/lib/cart-events": { notifyCartChanged: () => {} },
      "@/shared/ui": { getStoredAccessToken: () => "test-token", getStoredRefreshToken: () => null },
    };
    const module = { exports: {} };
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/features/catalog-product-actions/ui/CatalogProductActions.tsx"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
    }).outputText, {
      module, exports: module.exports,
      require: name => { assert.ok(name in imports, name); return imports[name]; },
      window: {}, navigator: {},
    });
    const render = () => {
      cursor = 0;
      const tree = module.exports.CatalogCartButton({ initialInCart: quantity > 0, productId: 7, productName: "Товар", unit: "шт", ...quantityOptions });
      while (effects.length) effects.shift()();
      return tree;
    };
    const settled = () => { render(); return render(); };
    return {
      render: settled,
      quantity: () => {
        const tree = settled();
        return tree.type === "button" ? 0 : tree.props.children[1].props.children[0];
      },
      click: async direction => {
        const tree = settled();
        const button = tree.type === "button" ? tree : tree.props.children[direction === "minus" ? 0 : 2];
        button.props.onClick();
        await task;
        settled();
      },
    };
  };
  return { component, state, calls, errors, reject: () => { reject = true; }, switchStore: () => { selectedStoreId = 2; state.cart = { items: [], items_count: 0 }; } };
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
