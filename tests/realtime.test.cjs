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

function mount({ admin = false, customer = "customer", pathname = "/catalog", items = [], cartState = {} } = {}) {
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
    static CONNECTING = 0;
    readyState = 1;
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
    "@/entities/cart": { useCartStore: { getState: () => ({ ...cartState, cart: { items }, fetchCart: () => calls.push("cart") }) } },
    "@/entities/favorite": { useFavoritesStore: { getState: () => ({ fetchFavorites: () => calls.push("favorites") }) } },
  };
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: name => imports[name], window, document, location: window.location,
    Event, CustomEvent, URL, WebSocket: Socket });
  exports.useRealtime(admin, false);
  sockets[0].onopen();
  sockets[0].frame({ ready: true });
  return { window, document, calls, run, sockets, timers, cleanup, support,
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
  f.run(120);
  f.sockets[1].onopen();
  assert.equal(f.sockets[1].auth.token, "");
  ws.frame({ topics: ["favorites"] });
  f.run(300);
  assert.equal(f.calls.length, 3);
  f.cleanup();
  assert.equal(f.timers.size, 0);
});

test("publication changes notify listeners without refreshing the route", () => {
  for (const pathname of ["/offer", "/privacy", "/personal-data-consent", "/cookies", "/cart", "/checkout"]) {
    const f = mount({ pathname, customer: "" });
    const batches = [];
    f.document.addEventListener("grocery-live", e => batches.push([...e.detail]));
    f.sockets[0].frame({ topics: ["settings"] });
    f.run(300);
    assert.deepEqual(batches, [["settings"]]);
    assert.deepEqual(f.calls, []);
    f.cleanup();
  }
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
  f.run(120);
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


test("login during a WebSocket handshake authenticates once with the latest token", () => {
  const f = mount();
  f.login(null);
  f.run(120);
  const pending = f.sockets[1];
  pending.readyState = 0;
  f.login("first");
  f.login("second");
  assert.equal(f.sockets.length, 2);
  assert.equal(pending.closed, undefined);
  assert.equal(pending.auth, undefined);
  pending.readyState = 1;
  pending.onopen();
  assert.deepEqual(pending.auth, { token: "second" });
  f.cleanup();
  assert.equal(f.timers.size, 0);
});

test("a superseded WebSocket closes on open without sending credentials", () => {
  const f = mount();
  f.login("next");
  f.run(120);
  const pending = f.sockets[1];
  pending.readyState = 0;
  f.cleanup();
  assert.equal(pending.closed, undefined);
  pending.readyState = 1;
  pending.onopen();
  assert.equal(pending.closed, true);
  assert.equal(pending.auth, undefined);
  assert.equal(f.timers.size, 0);
});

test("account changes immediately drop old data and reconnect once to the final account", () => {
  const f = mount();
  f.login("second");
  f.login("third");
  assert.equal(f.sockets[0].closed, true);
  assert.equal(f.document.documentElement.dataset.live, undefined);
  assert.equal(f.sockets.length, 1);
  f.sockets[0].frame({topics: ["orders", "cart"]});
  f.run(120);
  assert.equal(f.sockets.length, 2);
  f.sockets[1].onopen();
  assert.deepEqual(f.sockets[1].auth, { token: "third" });
  f.run(300);
  assert.deepEqual(f.calls, []);
  f.document.visibilityState = "hidden";
  f.login(null);
  f.run(300);
  assert.equal(f.sockets.length, 2);
  f.document.visibilityState = "visible";
  f.document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(f.sockets.length, 3);
  f.cleanup();
  assert.equal(f.timers.size, 0);
});

test("the category editor refreshes its list without restarting the page", () => {
  const f = mount({ admin: true, pathname: "/admin/categories" });
  let updates = 0;
  f.document.addEventListener("grocery-live:catalog", () => { updates++; });
  f.sockets[0].frame({ topics: ["catalog"] });
  f.run(300);
  assert.equal(updates, 1);
  assert.deepEqual(f.calls, []);
  f.cleanup();
});

test("a departing admin page does not refresh data while the next document is loading", () => {
  const f = mount({ admin: true, pathname: "/admin/users" });
  f.sockets[0].frame({ topics: ["staff-account"] });
  f.window.dispatchEvent(new Event("beforeunload"));
  f.run(300);
  f.sockets[0].frame({ topics: ["staff-orders"] });
  f.run(300);
  assert.deepEqual(f.calls, []);
  f.window.dispatchEvent(new Event("pagehide"));
  f.run(5000);
  assert.equal(f.sockets.length, 1);
  assert.equal(f.timers.size, 0);
  f.window.dispatchEvent(new Event("pageshow"));
  f.sockets[1].frame({ ready: true });
  f.run(300);
  assert.deepEqual(f.calls, ["refresh"]);
  f.cleanup();
});

test("leaving a customer page suspends both new and delayed cart refreshes", () => {
  const cartState = { pendingAction: "add-item" };
  const f = mount({ cartState });
  f.sockets[0].frame({ topics: ["cart"] });
  f.run(300);
  f.window.dispatchEvent(new Event("beforeunload"));
  cartState.pendingAction = null;
  f.run(500);
  f.sockets[0].frame({ topics: ["catalog"] });
  f.run(300);
  assert.deepEqual(f.calls, []);
  f.run(2000);
  assert.deepEqual(f.calls, ["cart", "refresh"]);
  f.cleanup();
  assert.equal(f.timers.size, 0);
});

test("after cancelled navigation the same page still receives batched updates", () => {
  const f = mount({ admin: true, pathname: "/admin/users" });
  f.window.addEventListener("beforeunload", event => event.preventDefault());
  f.window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  f.sockets[0].frame({ topics: ["staff-account"] });
  f.run(300);
  assert.deepEqual(f.calls, []);
  f.run(2000);
  assert.deepEqual(f.calls, ["refresh"]);
  f.sockets[0].frame({ topics: ["staff-orders"] });
  f.run(300);
  assert.deepEqual(f.calls, ["refresh", "refresh"]);
  f.window.dispatchEvent(new Event("beforeunload"));
  f.cleanup();
  assert.equal(f.timers.size, 0);
});

test("dashboard refreshes live data without navigating, and revalidates changed permissions", () => {
  const f = mount({ admin: true, pathname: "/admin/dashboard" });
  const batches = [];
  f.document.addEventListener("grocery-live", e => batches.push([...e.detail]));
  f.sockets[0].frame({ topics: ["catalog", "staff-orders"] });
  f.run(300);
  assert.deepEqual(batches, [["catalog", "staff-orders"]]);
  assert.deepEqual(f.calls, []);
  f.sockets[0].frame({ topics: ["staff-account"] });
  f.run(300);
  assert.deepEqual(f.calls, ["refresh"]);
  f.cleanup();
});


test("checkout accepts a fresh cart started after a live event and still handles subsequent changes", () => {
  const cartState = { readVersion: 2, confirmedFreshRead: 1 };
  const f = mount({ pathname: "/checkout", cartState });
  const [ws] = f.sockets;
  ws.frame({ topics: ["cart"] });
  cartState.readVersion = 3;
  cartState.confirmedFreshRead = 3;
  f.run(300);
  assert.deepEqual(f.calls, []);
  ws.frame({ topics: ["catalog"] });
  f.run(300);
  assert.deepEqual(f.calls, ["cart"]);
  f.cleanup();
});

test("a pending refresh covers an earlier event only after it succeeds", () => {
  for (const [newer, success] of [[false, true], [true, true], [true, false]]) {
    let invalidations = 0;
    const cartState = {
      readVersion: 2, confirmedFreshRead: 1, isLoading: true,
      invalidatePendingRead: () => invalidations++,
    };
    const f = mount({ pathname: "/checkout", cartState });
    const [ws] = f.sockets;
    ws.frame({ topics: ["coupons"] });
    assert.equal(invalidations, 1);
    if (newer) cartState.readVersion++;
    f.run(300);
    cartState.isLoading = false;
    if (success) cartState.confirmedFreshRead = cartState.readVersion;
    f.run(500);
    assert.deepEqual(f.calls, newer && success ? [] : ["cart"]);
    f.cleanup();
  }
});
