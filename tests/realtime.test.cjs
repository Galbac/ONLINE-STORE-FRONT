const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const path = require("node:path");
const { readFileSync } = require("node:fs");

const source = readFileSync(path.join(__dirname, "../src/app/useRealtime.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});

function mount({ admin = false, customer = "customer", pathname = "/catalog", items = [] } = {}) {
  const sockets = [], calls = [], timers = new Map();
  let cleanup, timer = 0;
  const window = Object.assign(new EventTarget(), {
    location: { origin: "https://shop.invalid", pathname },
    setTimeout(fn, delay) { timers.set(++timer, { fn, delay }); return timer; },
    clearTimeout(id) { timers.delete(id); },
  });
  const document = Object.assign(new EventTarget(), { documentElement: { dataset: {} } });
  const run = max => {
    for (const [id, entry] of [...timers]) {
      if (entry.delay <= max && timers.delete(id)) entry.fn();
    }
  };
  class Socket {
    constructor(url) { this.url = url.href; sockets.push(this); }
    send(data) { this.auth = JSON.parse(data); }
    frame(data) { this.onmessage({ data: JSON.stringify(data) }); }
    close() { this.closed = true; }
  }
  const support = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(path.join(__dirname, "../src/shared/api/supportSocket.ts"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports: support, window });
  const imports = {
    "@/shared/api/supportSocket": support,
    react: { useEffect: effect => { cleanup = effect(); } },
    "next/navigation": { useRouter: () => ({ refresh: () => calls.push("refresh") }) },
    "@/shared/api/endpoints": { API_BASE_URL: "" },
    "@/shared/api/client": {},
    "@/shared/api/adminClient": { getStoredAdminAccessToken: () => "operator" },
    "@/shared/ui": { getStoredAccessToken: () => customer, getStoredRefreshToken: () => null },
    "@/entities/cart": { useCartStore: { getState: () => ({ cart: { items }, fetchCart: () => calls.push("cart") }) } },
    "@/entities/favorite": { useFavoritesStore: { getState: () => ({ fetchFavorites: () => calls.push("favorites") }) } },
  };
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: name => imports[name], window, document, location: window.location,
    Event, CustomEvent, URL, WebSocket: Socket });
  exports.useRealtime(admin, false);
  sockets[0].onopen();
  sockets[0].frame({ ready: true });
  return { document, calls, run, sockets, timers, cleanup, support,
    login(token) { customer = token; window.dispatchEvent(new Event("grocery-auth-changed")); } };
}

test("one socket batches changes and discards stale account events on logout", () => {
  const f = mount();
  const [ws] = f.sockets;
  assert.equal(ws.url, "wss://shop.invalid/api/ws");
  assert.deepEqual(ws.auth, { token: "customer" });
  ws.frame({ topics: ["catalog","cart"] });
  ws.frame({ topics: ["catalog","favorites"] });
  f.run(300);
  assert.deepEqual(f.calls, ["cart", "favorites", "refresh"]);
  ws.frame({ topics: ["cart"] });
  f.login(null);
  assert.equal(ws.closed, true);
  f.sockets[1].onopen();
  assert.equal(f.sockets[1].auth.token, "");
  ws.frame({ topics: ["favorites"] });
  f.run(300);
  assert.equal(f.calls.length, 3);
  f.cleanup();
  assert.equal(f.timers.size, 0);
});

test("operator only reloads the affected list and catches up on reconnect", async () => {
  const f = mount({ admin: true, pathname: "/admin/feedback" });
  const [ws] = f.sockets;
  assert.equal(ws.auth.token, "operator");
  const batches = [];
  f.document.addEventListener("grocery-live", e => batches.push([...e.detail]));
  f.document.hidden = true;
  ws.frame({ topics: ["staff-support"] });
  f.run(300);
  assert.deepEqual(batches, []);
  f.document.hidden = false;
  f.document.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual(batches, [["staff-support"]]);
  assert.deepEqual(f.calls, []);
  await ws.onclose({ code: 1013 });
  assert.equal(f.document.documentElement.dataset.live, undefined);
  f.run(1500);
  assert.equal(f.sockets.length, 2);
  f.sockets[1].frame({ ready: true });
  f.run(300);
  assert.ok(batches[1].includes("staff-support"));
  assert.ok(batches[1].includes("staff-orders"));
  assert.equal(f.document.documentElement.dataset.live, "1");
  f.cleanup();
});

test("watchdog restores fallback when heartbeats stop", () => {
  const f = mount({ customer: null });
  f.run(50000);
  assert.equal(f.sockets[0].closed, true);
  assert.equal(f.document.documentElement.dataset.live, undefined);
  f.cleanup();
  assert.equal(f.timers.size, 0);
});

test("support replies match requests and an interrupted write is never replayed", async () => {
  const f = mount();
  const ws = f.sockets[0];
  const first = f.support.supportRequest("thread", "customer", {}, 41);
  const id = ws.auth.request_id;
  const second = f.support.supportRequest("reply", "customer", { message: "Спасибо" }, 41);
  assert.equal(ws.auth.support, "reply");
  assert.equal(ws.auth.feedback_id, 41);
  assert.equal(ws.auth.token, undefined);
  ws.frame({ request_id: ws.auth.request_id, data: { status: "new" } });
  ws.frame({ request_id: id, data: { status: "resolved" } });
  assert.equal((await second).status, "new");
  assert.equal((await first).status, "resolved");
  const write = f.support.supportRequest("create", "customer", { message: "Вопрос" });
  f.login("next");
  await assert.rejects(write, /прервано/);
  f.sockets[1].onopen();
  f.sockets[1].frame({ ready: true });
  assert.deepEqual(f.sockets[1].auth, { token: "next" });
  f.cleanup();
});

test("store stock changes refresh the counters of items already in the cart", () => {
  for (const pathname of ["/search", "/catalog", "/product/pear"]) {
    for (const items of [[], [{ product_id: 7 }]]) {
      const f = mount({ pathname, items });
      f.sockets[0].frame({ topics: ["catalog"] });
      f.sockets[0].frame({ topics: ["catalog"] });
      f.run(300);
      assert.deepEqual(f.calls, items.length ? ["cart", "refresh"] : ["refresh"]);
      f.cleanup();
    }
  }
});
