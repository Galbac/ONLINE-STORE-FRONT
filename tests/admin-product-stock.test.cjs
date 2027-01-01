const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function formFixture(kind) {
  const calls = [];
  const tasks = [];
  const states = [];
  let cursor = 0;
  function useState(initial) {
    const index = cursor++;
    if (index === states.length) states.push(initial);
    return [states[index], value => { states[index] = value; }];
  }
  const product = { id: 45, name: "Яблоки", slug: "apples", unit: "шт", price: "100", stock_quantity: "7", low_stock_threshold: "2", images: [], is_active: true, is_available: true };
  const api = Object.fromEntries(["create", "update", "updateStock", "updateAvailability"].map(method => [method, async (...args) => { calls.push({ method, args }); return product; }]));
  const noop = () => null;
  const imports = {
    "@/shared/ui/AdminSection": {},
    "@/shared/ui/ReadySubmit": { ReadySubmit: "button" },
    "@/shared/lib/useFormChanges": { useFormChanges: () => ({bindings: { onChange: noop }, changed: true, submit: handler => handler}), saveInTransition: (start, save) => start(save) },
    "@/shared/ui/catalog-fields": {},
    "@/shared/ui/food-fields": { FoodFields: () => null },
    "@/shared/lib/food-info": require("./helpers/food-info.cjs"),
    "@/shared/ui/action-dialog": { confirmAction: async () => false },
    react: { useState, useRef: current => ({ current }), useEffect: noop, useTransition: () => [false, callback => tasks.push(callback())] },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { default: noop },
    "lucide-react": new Proxy({}, { get: () => noop }),
    "@/entities/admin-product": { adminProductApi: api },
    "@/shared/api": { getStoredAdminAccessToken: () => "test-token", getAdminErrorMessage: () => "error", AdminApiError: class extends Error {} },
    "@/shared/config": { STORE_SEO_NAME: "Победа Кизляр", STORE_SEO_TITLE: "Магазин Победа Кизляр", cn: (...args) => args.filter(Boolean).join(" "), ROUTES: { ADMIN_PRODUCT_EDIT: id => `/admin/products/${id}` } },
    "@/shared/lib/format": { formatSyncStatus: value => value },
    "@/shared/lib/hooks": { useIsHydrated: () => true },
  };
  const module = { exports: {} };
  const component = kind === "create" ? "AdminProductCreateForm" : "AdminProductEditForm";
  const file = `../src/features/${kind}-admin-product/ui/${component}.tsx`;
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, {
    module, exports: module.exports,
    require: name => { assert.ok(name in imports, name); return imports[name]; },
    FormData: class { constructor(values) { this.values = values; } get(key) { return this.values[key] ?? null; } },
    window: { location: { replace: url => calls.push({ method: "navigate", url }) } },
  });
  const render = () => {
    cursor = 0;
    const tree = module.exports[component]({ canUpdate: true, canDelete: true, categories: [], product, onSaved: async () => { calls.push({ method: "saved" }); } });
    return tree.type === "form" ? tree : tree.props.children.find(child => child?.type === "form");
  };
  const values = { name: "Яблоки", slug: "apples", unit: "шт", price: "100", category_id: "1", product_type: "piece", quantity_step: "1", min_quantity: "1", low_stock_threshold: "2", is_available: "true", is_active: "true", stock_quantity: "99" };
  return {
    calls,
    api,
    alert: () => render().props.children[0].props.children.find(child => child?.props?.role === "alert")?.props.children,
    change: extra => render().props.onChange({ currentTarget: { ...values, ...extra } }),
    submit: async extra => {
      render().props.onSubmit({ preventDefault() {}, currentTarget: { ...values, ...extra } });
      await Promise.all(tasks);
    },
  };
}

test("metadata save cannot overwrite store aggregate with stale stock from a form", async () => {
  const f = formFixture("edit");
  await f.submit();
  const update = f.calls.find(call => call.method === "update");
  assert.ok(update);
  assert.equal(update.args[1].low_stock_threshold, "2");
  assert.equal(Object.hasOwn(update.args[1], "stock_quantity"), false);
  assert.equal(f.calls.some(call => call.method === "updateStock"), false);
  assert.equal(f.calls.filter(call => call.method === "saved").length, 1);
});

test("new product starts at zero until stocks are assigned to a specific store", async () => {
  const f = formFixture("create");
  await f.submit();
  const created = f.calls.find(call => call.method === "create");
  assert.equal(created.args[0].stock_quantity, "0");
  assert.equal(f.calls.find(call => call.method === "navigate").url, "/admin/products/45");
});

test("product creation and editing use the same local SEO title and description", async () => {
  for (const kind of ["create", "edit"]) {
    const f = formFixture(kind);
    await f.submit({ name: "Яблоки Гала" });
    const create = kind === "create";
    const call = f.calls.find(item => item.method === (create ? "create" : "update"));
    const { seo } = call.args[create ? 0 : 1];
    assert.equal(seo.meta_title, "Яблоки Гала — купить с доставкой | Магазин Победа Кизляр");
    assert.equal(seo.meta_description, "Купить Яблоки Гала в интернет-магазине «Победа Кизляр». Заказывайте продукты с доставкой на дом.");
  }
});

test("product forms reject a lower or equal old price and allow a real discount", async () => {
  for (const kind of ["create", "edit"]) {
    const f = formFixture(kind);
    for (const old_price of ["9.90", "89.90"]) {
      await f.submit({ price: "89.90", old_price });
      assert.equal(f.calls.length, 0);
    }
    await f.submit({ price: "89.90", old_price: "109.90" });
    assert.equal(f.calls[0].method, kind === "create" ? "create" : "update");
  }
});

for (const kind of ["create", "edit"]) {
  test(kind + " rechecks invalid prices on correction without saving or losing a server error", async () => {
    const f = formFixture(kind);
    await f.submit({ old_price: "85" });
    assert.match(f.alert(), /Цена до скидки/);
    f.change({ old_price: "100" });
    assert.match(f.alert(), /Цена до скидки/);
    f.change({ old_price: "110" });
    assert.equal(f.alert(), undefined);
    assert.equal(f.calls.length, 0);
    f.api[kind === "create" ? "create" : "update"] = async () => { throw new Error("server"); };
    await f.submit({ old_price: "110" });
    assert.equal(f.alert(), "error");
    f.change({ old_price: "120" });
    assert.equal(f.alert(), "error");
  });
}

test("invalid creation data never sends a product mutation", async () => {
  const f = formFixture("create");
  await f.submit({ name: "  " });
  assert.equal(f.calls.length, 0);
});

function storeModel() {
  const source = fs.readFileSync(path.join(__dirname, "../src/features/edit-admin-product/model/buildStoreUpdate.ts"), "utf8");
  const result = {};
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports: result });
  return result;
}

test("editing store prices or stock sends only changed values, including explicit resets", () => {
  const result = storeModel();
  const store = { stock_quantity: "7.000", price: "90.00", old_price: "120.00", uses_base_price: false };
  const build = (extra, base = false, original = store) => {
    const fields = { stock_quantity: "7", price: "90", old_price: "120", ...extra };
    return { ...result.buildStoreUpdate({ ...fields, uses_base_price: base }, original) };
  };
  assert.deepEqual(build({}), {});
  assert.deepEqual(build({ price: "95.65" }), { price: "95.65" });
  assert.deepEqual(build({ stock_quantity: "0" }), { stock_quantity: "0" });
  assert.deepEqual(build({ old_price: "" }), { old_price: null });
  assert.deepEqual(build({}, true), { price: null });
  assert.deepEqual(build({ stock_quantity: "2.5" }, true, { ...store, uses_base_price: true }), { stock_quantity: "2.5" });
  assert.deepEqual(build({}, false, { ...store, uses_base_price: true }), { price: "90", old_price: "120" });
});

test("one save separates changes by store and skips already saved rows on retry", () => {
  const { buildStoreRows } = storeModel();
  const product = { price: "129.90", old_price: null };
  const stores = [6, 3, 5].map(store_id => ({
    store_id, uses_base_price: true, stock_quantity: "0.000", ...product,
  }));
  const edits = { 6: { stock_quantity: "19" }, 3: { stock_quantity: "9", uses_base_price: false, price: "141.55" } };
  const { rows, updates } = buildStoreRows(stores, edits, product);
  assert.equal(updates.length, 2);
  assert.equal(updates[0].draft.store_id, 6);
  assert.deepEqual({ ...updates[0].changes }, { stock_quantity: "19" });
  assert.equal(updates[1].draft.store_id, 3);
  assert.deepEqual({ ...updates[1].changes }, { stock_quantity: "9", price: "141.55" });
  stores[0] = rows[0].draft;
  const retry = buildStoreRows(stores, edits, product);
  assert.equal(retry.updates.length, 1);
  assert.equal(retry.updates[0].draft.store_id, 3);
});

test("returning to the base price shows the current product price and clears the store discount", () => {
  const { buildStoreRows } = storeModel();
  const saved = { store_id: 3, uses_base_price: false, stock_quantity: "9", price: "100", old_price: "120" };
  const { updates } = buildStoreRows([saved], { 3: { uses_base_price: true, price: "105" } }, { price: "129.90" });
  assert.equal(updates[0].draft.price, "129.9");
  assert.equal(updates[0].draft.old_price, null);
  assert.deepEqual({ ...updates[0].changes }, { price: null });
});

test("product forms preserve a zero nutrient, basis and composition", async () => {
  for (const kind of ["create", "edit"]) {
    const f = formFixture(kind);
    await f.submit({ food_ingredients: " Молоко, закваска ", food_basis: "100 мл", food_fat: "0", food_protein: "3,2" });
    const create = kind === "create";
    const payload = f.calls.find(item => item.method === (create ? "create" : "update")).args[create ? 0 : 1];
    assert.deepEqual({ ...payload.food_info }, { ingredients: "Молоко, закваска", basis: "100 мл", fat: "0", protein: "3.2" });
  }
});
