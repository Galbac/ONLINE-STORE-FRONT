const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function fixture(items, { paginate = false, failPage = null } = {}) {
  const fetchedPages = [];
  const calls = [];
  let rejectFetch = false;
  const imports = {
    "@/entities/delivery": { useStoreBranch: { getState: () => ({ selectedStore: { id: 1 } }) } },
    zustand: { create: () => initialize => {
      let state;
      const set = patch => { state = { ...state, ...patch }; };
      const get = () => state;
      state = initialize(set, get);
      const store = selector => selector(state);
      store.getState = get; store.setState = set;
      return store;
    } },
    "zustand/middleware": { persist: initialize => initialize },
    "@/shared/lib/safe-storage": { safeJsonStorage: () => undefined },
    "../api/favoriteApi": { favoriteApi: { getList: async ({ page }) => { fetchedPages.push(page); if (rejectFetch || page === failPage) throw new Error("Сеть недоступна"); return { items: paginate ? items.slice((page - 1) * 100, page * 100) : items, pages: paginate ? Math.ceil(items.length / 100) : 1, page, total: items.length }; } } },
    "@/entities/cart": {
      cartApi: { addItem: async params => { calls.push(params); return { cart: { items: [], items_count: calls.length } }; } },
      useCartStore: { setState: () => {} },
    },
    "@/shared/lib/favorite-events": { notifyFavoritesChanged: () => {} },
    "@/shared/lib/cart-events": { notifyCartChanged: () => {} },
    "@/shared/lib/hooks": { useIsHydrated: () => true },
    "@/shared/api": { extractErrorMessage: error => error.message },
  };
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/entities/favorite/model/favoriteStore.ts"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { module, exports: module.exports, require: name => { assert.ok(name in imports, name); return imports[name]; } });
  const store = module.exports.useFavoritesStore;
  store.setState({ items });
  return { store, calls, fetchedPages, failFetch: () => { rejectFetch = true; }, recoverFetch: () => { rejectFetch = false; } };
}

for (const [minimum, step] of [["3", "1"], ["0.001", "0.1"]]) {
  test("bulk favorites add uses minimum " + minimum + " rather than step " + step, async () => {
    const f = fixture([{ id: 7, name: "Товар", min_quantity: minimum, quantity_step: step, is_available: true }]);
    const result = await f.store.getState().addAllToCart();
    assert.equal(result.addedCount, 1);
    assert.equal(f.calls[0].quantity, Number(minimum));
  });
}

test("partial favorites add reports failed and added counts", async () => {
  const f = fixture([{ id: 7, min_quantity: "3", is_available: true }, { id: 8, min_quantity: "1", is_available: false }]);
  const result = await f.store.getState().addAllToCart();
  assert.equal(result.addedCount, 1);
  assert.equal(result.failedCount, 1);
  assert.match(f.store.getState().errorMessage, /Добавлено товаров: 1/);
  assert.match(f.store.getState().errorMessage, /Не удалось добавить: 1/);
});

test("favorites load failure is visible and successful retry clears it", async () => {
  const f = fixture([{ id: 7, min_quantity: "3", is_available: true }]);
  f.failFetch();
  await f.store.getState().fetchFavorites();
  assert.equal(f.store.getState().isLoading, false);
  assert.equal(f.store.getState().errorMessage, "Сеть недоступна");
  f.recoverFetch();
  await f.store.getState().fetchFavorites();
  assert.equal(f.store.getState().errorMessage, null);
  assert.equal(f.store.getState().items.length, 1);
});


test("favorites load every backend page without silently dropping items after 100", async () => {
  const f = fixture(Array.from({ length: 101 }, (_, index) => ({ id: index + 1 })), { paginate: true });
  f.store.setState({ items: [] });
  await f.store.getState().fetchFavorites();
  assert.equal(f.store.getState().items.length, 101);
  assert.deepEqual(f.fetchedPages, [1, 2]);
});

test("second-page failure preserves existing favorites rather than publishing a partial list", async () => {
  const f = fixture(Array.from({ length: 101 }, (_, index) => ({ id: index + 1 })), { paginate: true, failPage: 2 });
  f.store.setState({ items: [{ id: 501 }] });
  await f.store.getState().fetchFavorites();
  assert.equal(f.store.getState().items.length, 1);
  assert.equal(f.store.getState().items[0].id, 501);
  assert.equal(f.store.getState().errorMessage, "Сеть недоступна");
});
