const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function createCart(cartApi) {
  let state;
  let storeId = 1;
  const events = [];
  const useStoreBranch = selector => selector(useStoreBranch.getState());
  useStoreBranch.getState = () => ({ selectedStore: { id: storeId } });
  const useCartStore = selector => selector(state);
  useCartStore.getState = () => state;
  const imports = {
    sonner: { toast: { error() {} } },
    zustand: { create: () => build => (state = build(patch => Object.assign(state, patch), () => state)) },
    "zustand/middleware": { persist: build => build },
    "@/shared/lib/safe-storage": { safeJsonStorage() {} },
    "@/entities/delivery": { useStoreBranch },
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
  return { state, events, useCartStore, useStoreBranch, changeStore: next => { storeId = next; } };
}

module.exports = { createCart };
