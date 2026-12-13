const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function fixture(initialTracking, props = {}) {
  const slots = [];
  const effects = [];
  const intervals = new Map();
  const calls = [];
  const document = { visibilityState: "visible", addEventListener() {}, removeEventListener() {} };
  let cursor = 0;
  let nextData = { order_id: 45, order_number: "NEW", current_status: "assembling", delivery_type: "pickup", steps: [] };
  const noop = () => null;
  const imports = {
    react: {
      useState: initial => { const slot = cursor++; if (!(slot in slots)) slots[slot] = initial; return [slots[slot], value => { slots[slot] = typeof value === "function" ? value(slots[slot]) : value; }]; },
      useRef: initial => { const slot = cursor++; if (!(slot in slots)) slots[slot] = { current: initial }; return slots[slot]; },
      useEffect: (callback, deps) => { const slot = cursor++; if (!slots[slot] || deps.some((value, index) => !Object.is(value, slots[slot][index]))) { slots[slot] = deps; effects.push(callback); } },
    },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "lucide-react": new Proxy({}, { get: () => noop }),
    "@/entities/order": { orderApi: { getTracking: async (id, token) => { calls.push({ id, token }); return nextData; } } },
    "@/shared/ui": { getStoredAccessToken: () => "test-token" },
  };
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, "../src/widgets/order-tracking/ui/OrderTrackingTimeline.tsx"), "utf8");
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, {
    module, exports: module.exports,
    require: name => { assert.ok(name in imports, name); return imports[name]; },
    document, AbortController, setInterval: callback => { intervals.set(1, callback); return 1; }, clearInterval: id => intervals.delete(id),
  });
  const render = () => { cursor = 0; return module.exports.OrderTrackingTimeline({ orderId: 45, initialTracking, ...props }); };
  render();
  const cleanups = effects.splice(0).map(callback => callback());
  return { calls, document, intervals, render, cleanups, setData: data => { nextData = data; }, tick: async () => { intervals.get(1)?.(); await new Promise(setImmediate); } };
}

const initial = { order_id: 45, order_number: "INITIAL", current_status: "new", delivery_type: "pickup", steps: [] };

test("tracking updates the order view and cancels pending work on unmount", async () => {
  const updates = [];
  const f = fixture(initial, { onUpdate: async (data, signal) => updates.push({ data, signal }) });
  await f.tick();
  assert.equal(updates.length, 1);
  assert.equal(updates[0].data.current_status, "assembling");
  assert.equal(updates[0].signal.aborted, false);
  for (const cleanup of f.cleanups) cleanup?.();
  assert.equal(updates[0].signal.aborted, true);
  const pending = fixture(initial, { paused: true });
  await pending.tick();
  assert.equal(pending.calls.length, 0);
});

test("a failed order refresh retries before considering delivery final", async () => {
  let attempts = 0;
  const f = fixture(initial, { onUpdate: async () => {
    if (++attempts === 1) throw new Error("offline");
  } });
  f.setData({ ...initial, current_status: "delivered" });
  await f.tick();
  await f.tick();
  await f.tick();
  assert.equal(attempts, 2);
  assert.equal(f.calls.length, 2);
});

test("preloaded tracking is rendered immediately without a duplicate initial request", () => {
  const f = fixture(initial);
  assert.equal(f.calls.length, 0);
  assert.equal(f.render().props["aria-busy"], false);
  assert.match(JSON.stringify(f.render()), /INITIAL/);
});

test("preloaded tracking still refreshes in the background with the current token", async () => {
  const f = fixture(initial);
  await f.tick();
  assert.deepEqual(f.calls, [{ id: 45, token: "test-token" }]);
  assert.match(JSON.stringify(f.render()), /NEW/);
  assert.equal(f.render().props["aria-busy"], false);
});

test("hidden and completed tracking does not poll", async () => {
  const hidden = fixture(initial);
  hidden.document.visibilityState = "hidden";
  await hidden.tick();
  const complete = fixture({ ...initial, current_status: "completed" });
  await complete.tick();
  assert.equal(hidden.calls.length + complete.calls.length, 0);
});

test("missing preloaded data is fetched and unmount removes its polling timer", async () => {
  const f = fixture(null);
  await new Promise(setImmediate);
  assert.equal(f.calls.length, 1);
  assert.match(JSON.stringify(f.render()), /NEW/);
  f.cleanups.forEach(cleanup => cleanup?.());
  assert.equal(f.intervals.size, 0);
});
