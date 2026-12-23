const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../src/shared/lib/hooks/useVisibleRefresh.ts"), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function mount(refresh, enabled = true, topic) {
  const api = {};
  const cleanups = [];
  const events = new Map();
  const changes = [];
  const window = {
    setInterval(fn, delay) { assert.equal(delay, 15000); events.set("tick", fn); return 5; },
    clearInterval(id) { assert.equal(id, 5); events.delete("tick"); },
    addEventListener(name, fn) { events.set(name, fn); },
    removeEventListener(name, fn) { assert.equal(events.get(name), fn); events.delete(name); },
  };
  const document = { ...window, visibilityState: "visible" };
  const react = {
    useRef: current => ({ current }),
    useEffect: effect => cleanups.push(effect()),
    useState: initial => [initial, next => changes.push(next)],
  };
  vm.runInNewContext(compiled, {
    exports: api, require: name => { assert.equal(name, "react"); return react; },
    AbortController, document, window,
  });
  api.useVisibleRefresh(refresh, enabled, 15000, topic);
  return { events, changes, document, close: () => cleanups.forEach(fn => fn?.()) };
}

test("hidden queues and pending order actions do not trigger background requests", async () => {
  let requests = 0;
  const paused = mount(async () => requests++, false);
  assert.equal(paused.events.size, 0);
  const page = mount(async () => requests++);
  page.document.visibilityState = "hidden";
  await page.events.get("tick")();
  await page.events.get("online")();
  assert.equal(requests, 0);
  page.document.visibilityState = "visible";
  await page.events.get("visibilitychange")();
  assert.equal(requests, 1);
  page.close();
  assert.equal(page.events.size, 0);
});

test("only one request runs and leaving the page aborts an outstanding refresh", async () => {
  const signals = [];
  let finish;
  const page = mount(signal => {
    signals.push(signal);
    return new Promise(resolve => { finish = resolve; });
  });
  const pending = page.events.get("tick")();
  await page.events.get("visibilitychange")();
  await page.events.get("tick")();
  assert.equal(signals.length, 1);
  page.close();
  assert.equal(signals[0].aborted, true);
  finish();
  await pending;
  assert.deepEqual(page.changes, []);
});

test("temporary network errors are visible until a successful refresh", async () => {
  let online = false;
  const page = mount(async () => { if (!online) throw new Error("offline"); });
  await page.events.get("tick")();
  online = true;
  await page.events.get("online")();
  assert.deepEqual(page.changes, [true, false]);
  page.close();
});

test("live order queues coalesce during a request and poll only when disconnected", async () => {
  let requests = 0, release;
  const f = mount(async () => {
    if (++requests === 1) await new Promise(resolve => { release = resolve; });
  }, true, "staff-orders");
  f.document.documentElement = { dataset: { live: "1" } };
  await f.events.get("tick")();
  assert.equal(requests, 0);
  const live = f.events.get("grocery-live:staff-orders");
  live();
  live();
  live();
  assert.equal(requests, 1);
  release();
  await new Promise(setImmediate);
  assert.equal(requests, 2);
  delete f.document.documentElement.dataset.live;
  await f.events.get("tick")();
  assert.equal(requests, 3);
  f.close();
  assert.equal(f.events.size, 0);
});
