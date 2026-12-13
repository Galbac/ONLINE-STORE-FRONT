const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const origin = "https://shop.example";
const fixture = routes => {
  const calls = [];
  const handlers = {};
  const clients = routes.map(route => ({
    url: origin + route,
    focus: async () => calls.push(["focus", route]),
    navigate: async url => {
      calls.push(["navigate", route, url]);
      return { focus: async () => calls.push(["focus", url]) };
    },
  }));
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../public/sw.js"), "utf8"), {
    URL,
    self: {
      location: { origin },
      addEventListener: (name, callback) => { handlers[name] = callback; },
      clients: { matchAll: async () => clients, openWindow: async url => calls.push(["open", url]) },
    },
  });
  return async (url, action = "open") => {
    let task;
    handlers.notificationclick({
      notification: { data: { url }, close: () => calls.push(["close"]) },
      action, waitUntil: promise => { task = promise; },
    });
    await task;
    return calls;
  };
};

test("push preserves the operator tab and waits for the shopper tab to navigate", async () => {
  const click = fixture(["/admin/products/8", "/profile"]);
  const target = origin + "/profile/orders/71";
  assert.deepEqual(await click("/profile/orders/71"), [
    ["close"], ["navigate", "/profile", target], ["focus", target],
  ]);
});

test("push prefers an already open order and never replaces edits or checkout", async () => {
  assert.deepEqual(await fixture(["/", "/profile/orders/71"])("/profile/orders/71"), [
    ["close"], ["focus", "/profile/orders/71"],
  ]);
  assert.deepEqual(await fixture(["/checkout", "/admin", "/feedback"])("/profile/orders/71"), [
    ["close"], ["open", origin + "/profile/orders/71"],
  ]);
});

test("close does not navigate and foreign destinations cannot leave the store", async () => {
  assert.deepEqual(await fixture(["/"])("/checkout", "close"), [["close"]]);
  assert.deepEqual(await fixture(["/admin/products"])("https://outside.invalid/path"), [
    ["close"], ["open", origin + "/"],
  ]);
});
