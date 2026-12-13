const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../src/shared/lib/auth-token/logout.ts"), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function fixture(pathname) {
  const keys = new Map(), listeners = new Map(), removed = [];
  let reloads = 0;
  const window = {
    localStorage: { getItem: key => keys.get(key), setItem: (key, value) => keys.set(key, value) },
    sessionStorage: { removeItem: key => removed.push(key) },
    location: { pathname, reload: () => reloads++ },
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: name => listeners.delete(name),
  };
  const api = {};
  vm.runInNewContext(compiled, { exports: api, window });
  return { api, keys, listeners, removed, reloads: () => reloads, window };
}

for (const area of ["admin", "customer"]) {
  test(area + " logout clears session storage in another tab without sharing credentials", () => {
    const f = fixture(area === "admin" ? "/admin/orders" : "/profile");
    const close = f.api.watchLogout();
    f.api.notifyLogout(area);
    const [key, version] = [...f.keys.entries()][0];
    assert.match(version, /^\d+$/);
    f.listeners.get("storage")({ key });
    const prefix = area === "admin" ? "admin_" : "";
    assert.deepEqual(f.removed, [prefix + "access_token", prefix + "refresh_token"]);
    assert.equal(f.reloads(), 1);
    f.listeners.get("pageshow")({ persisted: true });
    assert.equal(f.reloads(), 1);
    close();
    assert.equal(f.listeners.size, 0);
  });
}

test("resuming a frozen page only reloads when its own session ended", () => {
  const f = fixture("/profile");
  f.api.watchLogout();
  f.api.notifyLogout("admin");
  f.listeners.get("pageshow")({ persisted: true });
  assert.equal(f.reloads(), 0);
  f.api.notifyLogout("customer");
  f.listeners.get("pageshow")({ persisted: true });
  assert.equal(f.reloads(), 1);
});

test("storage restrictions do not interrupt logout", () => {
  const f = fixture("/admin/orders");
  Object.defineProperty(f.window, "localStorage", { get() { throw new Error("blocked"); } });
  const close = f.api.watchLogout();
  assert.doesNotThrow(() => f.api.notifyLogout("admin"));
  close();
});
