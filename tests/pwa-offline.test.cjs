const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const fixture = ({ offline = false, missingCache = false, brokenCache = false } = {}) => {
  const handlers = {};
  const cached = new Response("Cached offline instructions");
  let fetches = 0;
  const writes = [];
  const deleted = [];
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../public/sw.js"), "utf8"), {
    URL, Response,
    self: {
      location: { origin: "https://shop.example" },
      addEventListener: (name, callback) => { handlers[name] = callback; },
      clients: { claim: async () => {} },
    },
    fetch: async () => { fetches++; if (offline) throw new Error("Offline"); return new Response("Private account page"); },
    caches: {
      match: async () => { if (brokenCache) throw new Error("Storage unavailable"); return missingCache ? undefined : cached; },
      open: async () => ({ put: async (...args) => writes.push(args) }),
      keys: async () => ["grocery-store-cache-v6", "grocery-store-cache-v7", "another-app-cache"],
      delete: async key => { deleted.push(key); },
    },
  });
  const request = (pathname, mode = "navigate", method = "GET") => {
    let response;
    handlers.fetch({ request: { url: `https://shop.example${pathname}`, mode, method }, respondWith: value => { response = value; } });
    return response;
  };
  return { request, writes, deleted, cached, get fetches() { return fetches; }, activate: () => { let task; handlers.activate({ waitUntil: value => { task = value; } }); return task; } };
};

test("customer and admin navigation both get offline instructions without caching private HTML", async () => {
  const f = fixture({ offline: true });
  for (const pathname of ["/", "/profile/orders", "/admin/dashboard", "/admin/orders/1"]) {
    assert.equal(await f.request(pathname), f.cached, pathname);
  }
  assert.equal(f.writes.length, 0);
});

test("evicted or inaccessible offline cache still produces a readable response", async () => {
  for (const options of [{ missingCache: true }, { brokenCache: true }]) {
    const f = fixture({ offline: true, ...options });
    const response = await f.request("/profile");
    assert.equal(response.status, 503);
    assert.match(await response.text(), /Нет подключения к интернету/);
  }
});

test("online admin navigation is fetched fresh and never written to a cache", async () => {
  const f = fixture();
  const response = await f.request("/admin/dashboard");
  assert.equal(await response.text(), "Private account page");
  assert.equal(f.fetches, 1);
  assert.equal(f.writes.length, 0);
});

test("API, Next requests and non-GET operations are never replaced with an offline success", () => {
  const f = fixture({ offline: true });
  assert.equal(f.request("/api/admin/dashboard"), undefined);
  assert.equal(f.request("/_next/data/route.json", "cors"), undefined);
  assert.equal(f.request("/checkout", "navigate", "POST"), undefined);
  assert.equal(f.fetches, 0);
});

test("worker activation preserves current and unrelated application caches", async () => {
  const f = fixture();
  await f.activate();
  assert.deepEqual(f.deleted, ["grocery-store-cache-v6"]);
});
