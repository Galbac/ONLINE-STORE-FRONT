const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

async function initialize({ items = [], selected = null, cookie = "", pathname = "/catalog", fail = false, aborted = false } = {}) {
  const effects = [];
  let refreshes = 0;
  let clears = 0;
  const state = {
    selectedStore: selected,
    setSelectedStore(store) { state.selectedStore = store; document.cookie = "current_store_id=" + store.id; },
    clearSelectedStore() { clears++; state.selectedStore = null; document.cookie = ""; },
  };
  const document = { cookie, readyState: "complete" };
  const useStoreBranch = () => state;
  useStoreBranch.getState = () => state;
  const listeners = {};
  const imports = {
    react: {
      useEffect: effect => effects.push(effect),
      useCallback: callback => callback,
      useRef: current => ({ current }),
      useState: initial => [initial, () => {}],
      useTransition: () => [false, callback => callback()],
    },
    "next/navigation": { useRouter: () => ({ refresh() { refreshes++; } }), usePathname: () => pathname },
    "@/entities/delivery": { useStoreBranch, deliveryApi: { getAllPickupPoints: async () => {
      if (fail) throw new Error("offline");
      return { items };
    } } },
    "@/shared/api/client": { isLoginRedirectPending: () => false },
  };
  const source = readFileSync(path.join(__dirname, "../src/widgets/header/ui/StoreBranchSelector.tsx"), "utf8");
  const exports = {};
  const window = {
    location: { href: pathname },
    requestIdleCallback(callback) { callback(); return 1; },
    cancelIdleCallback() {}, clearTimeout() {},
    addEventListener(name, callback) { listeners[name] = callback; },
    removeEventListener() {},
  };
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, document, window, AbortController, console: { error() {} },
    require: name => imports[name] || {} });
  exports.useStoreBranchOptions();
  const cleanups = effects.map(effect => effect());
  if (aborted) listeners.pagehide();
  await new Promise(resolve => setImmediate(resolve));
  for (const cleanup of cleanups) cleanup?.();
  return { selected: state.selectedStore, cookie: document.cookie, clears, refreshes };
}

test("deleted last store clears both saved store and cookie and refreshes the catalogue", async () => {
  const result = await initialize({ selected: { id: 1 }, cookie: "current_store_id=1" });
  assert.equal(result.selected, null);
  assert.equal(result.cookie, "");
  assert.equal(result.clears, 1);
  assert.equal(result.refreshes, 1);
});

test("cookie without persisted store also recovers, and a fresh empty shop needs no refresh", async () => {
  assert.equal((await initialize({ cookie: "current_store_id=9" })).refreshes, 1);
  assert.equal((await initialize()).refreshes, 0);
});

test("empty store list clears selection on login without refreshing the form", async () => {
  const result = await initialize({ selected: { id: 1 }, cookie: "current_store_id=1", pathname: "/login" });
  assert.equal(result.selected, null);
  assert.equal(result.refreshes, 0);
});

test("failed or aborted requests preserve the selection", async () => {
  for (const options of [{ fail: true }, { aborted: true }]) {
    const result = await initialize({ selected: { id: 1 }, cookie: "current_store_id=1", ...options });
    assert.equal(result.selected.id, 1);
    assert.equal(result.clears, 0);
    assert.equal(result.refreshes, 0);
  }
});

test("existing store stays selected and deleted store falls back to an available branch", async () => {
  assert.equal((await initialize({ items: [{ id: 2 }], selected: { id: 1 }, cookie: "current_store_id=1" })).refreshes, 1);
  const result = await initialize({ items: [{ id: 2 }], selected: { id: 2 }, cookie: "current_store_id=2" });
  assert.equal(result.selected.id, 2);
  assert.equal(result.refreshes, 0);
});
