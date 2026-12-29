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

test("push shows the campaign photo over HTTPS and preserves the product link", async () => {
  const handlers = {};
  const shown = [];
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../public/sw.js"), "utf8"), {
    URL, self: {
      location: { origin },
      addEventListener: (name, callback) => { handlers[name] = callback; },
      registration: { showNotification: async (title, options) => shown.push({title, options}) },
    },
  });
  for (const image of ["https://shop.example/media/photo.png", "http://invalid/photo.png"]) {
    let task;
    handlers.push({
      data: { json: () => ({ title: "Скидка", body: "Яблоки", url: "/product/apple", image }) },
      waitUntil: promise => { task = promise; },
    });
    await task;
  }
  assert.equal(shown[0].title, "Скидка");
  assert.equal(shown[0].options.image, "https://shop.example/media/photo.png");
  assert.equal(shown[0].options.data.url, "/product/apple");
  assert.equal(shown[1].options.image, undefined);
});

test("links retain the selected message, ticket, order and coupon across roles", async () => {
  for (const route of ["/profile/notifications?notice=32", "/feedback?ticket=14", "/cart?coupon=9#promo-code"]) {
    const target = origin + route;
    assert.deepEqual(await fixture(["/admin/orders/8", "/profile/notifications?notice=2"])(route), [
      ["close"], ["navigate", "/profile/notifications?notice=2", target], ["focus", target],
    ]);
  }
  for (const route of ["/admin/feedback?ticket=55", "/admin/orders/assembly?order=3", "/admin/orders/courier?order=8"]) {
    assert.deepEqual(await fixture(["/profile", "/admin/orders/7"])(route), [["close"], ["open", origin + route]]);
    assert.deepEqual(await fixture(["/profile", route])(route), [["close"], ["focus", route]]);
  }
});
