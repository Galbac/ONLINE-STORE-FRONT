const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const { createCart } = require("./cart-store-fixture.cjs");

const status = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(
  path.join(__dirname, "../src/shared/lib/format/status.ts"), "utf8"
), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports: status });

test("only cancelled orders without a charge hide the payment requirement", () => {
  for (const state of ["failed", "unpaid", "not_paid", "cancelled", "canceled"]) {
    assert.equal(status.isCancelledWithoutPayment("cancelled", state), true);
    assert.equal(status.isCancelledWithoutPayment("pending_payment", state), false);
  }
  for (const state of [null, "paid", "authorized", "pending", "waiting_for_capture", "refund_pending", "partial_refunded", "refunded"]) {
    assert.equal(status.isCancelledWithoutPayment("cancelled", state), false);
  }
});

function fixture(view) {
  const slots = [], effects = [];
  const { useCartStore, useStoreBranch, events } = createCart({});
  const order = {
    id: 8, order_number: "ORD-8", status: "new", payment_status: "unpaid",
    payment_method: "on_delivery", items: [], delivery_type: "pickup",
    created_at: "2026-12-27T00:00:00Z", updated_at: "2026-12-27T00:00:00Z",
  };
  let cursor, reload, pending;
  let current = order;
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], value => { slots[i] = typeof value === "function" ? value(slots[i]) : value; }];
    },
    useEffect(fn) { effects.push(fn); },
    useCallback: fn => fn, useMemo: fn => fn(), useRef: initial => ({ current: initial }),
    useTransition: () => [false, fn => { pending = fn(); }],
  };
  const orderApi = {
    getById: async () => current,
    getStatus: async () => current,
    getProfileOrders: async () => ({ items: [current], total: 1 }),
    repeat: async () => ({ cart: { items: [{ id: 9 }], items_count: 1, warnings: [], final_price: "500" }, warnings: [] }),
    cancel: async () => { throw new Error("Статус уже изменился"); },
  };
  const imports = {
    react, "react/jsx-runtime": require("react/jsx-runtime"), "next/link": {}, "next/image": {},
    "next/navigation": { useSearchParams: () => new URLSearchParams() }, "lucide-react": {},
    "@/shared/lib/hooks/useLiveReload": { useLiveReload: (_, fn) => { reload = fn; } },
    "@/shared/lib/useModalFocus": { useModalFocus: () => ({ current: null }) },
    "@/shared/lib/pagination": { toPageSize: () => 10 }, "@/shared/ui/pagination": {},
    "@/shared/ui/action-dialog": { confirmAction: async () => false },
    "@/shared/ui": { getStoredAccessToken: () => "test", Button: "button" },
    "@/shared/config": { ROUTES: {}, cn: () => "" }, "@/shared/ui/select": {},
    "@/shared/api": { extractErrorMessage: err => err.message },
    "@/entities/auth": {}, "@/entities/order": { orderApi, formatRepeatOrderMessage: () => "Готово" },
    "@/entities/cart": { useCartStore }, "@/entities/delivery": { useStoreBranch }, "@/entities/payment": {},
    "@/shared/lib/format": { ...status, toPriceFormat: String },
    "@/widgets/order-tracking": { OrderTrackingTimeline: "timeline" },
    "./OrderCourierTips": {}, "./CancelOrderModal": { CancelOrderModal: "dialog" },
  };
  const source = fs.readFileSync(path.join(__dirname, "../src/widgets/profile-orders/ui", view + ".tsx"), "utf8");
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText, {
    exports, URLSearchParams,
    require: name => { assert.ok(name in imports, name); return imports[name]; },
  });
  const flat = node => Array.isArray(node) ? node.flatMap(flat)
    : node?.props ? [node, ...flat(node.props.children)] : [];
  const render = () => {
    cursor = 0;
    const nodes = flat(exports[view]({
      initialOrders: { items: [order] }, initialOrder: order, initialStatus: order, initialPayment: null,
    }));
    effects.splice(0).forEach(fn => fn());
    return nodes;
  };
  const find = type => render().find(el => el.type === type)?.props;
  const card = () => render().find(el => el.props.onRepeat)?.props;
  return {
    events, dialog: () => find("dialog"),
    async repeat() { card().onRepeat(order); await pending; },
    open() {
      if (view === "ProfileOrdersView") card().onCancel(order);
      else render().find(el => el.type === "button" && el.props.children.includes("Отменить заказ")).props.onClick();
      assert.ok(find("dialog"));
    },
    async change(status) {
      current = { ...order, status };
      if (view === "ProfileOrdersView") {
        reload();
        render();
        await new Promise(setImmediate);
      } else {
        await find("timeline").onUpdate({ current_status: status, cancel_allowed_by_status: false }, new AbortController().signal);
      }
      render();
    },
    async reject() { find("dialog").onConfirm(); await pending; },
  };
}

test("order details always link back to history and only transient failures offer a retry", () => {
  const source = fs.readFileSync(path.join(__dirname, "../src/widgets/profile-orders/ui/ProfileOrderDetailsPage.tsx"), "utf8");
  const imports = {
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { default: "a" },
    "@/shared/config": { ROUTES: { PROFILE_ORDERS: "/profile/orders" } },
    "@/shared/ui": { Button: "button", Container: "div" },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source + "\nexport { ProfileOrderDetailsError };", {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, require: name => imports[name] || {} });
  for (const unavailable of [true, false]) {
    const markup = require("react-dom/server").renderToStaticMarkup(
      exports.ProfileOrderDetailsError({ unavailable, onRetry() {} }),
    );
    assert.match(markup, /href="\/profile\/orders"/);
    assert.equal(markup.includes("Повторить загрузку"), !unavailable);
    assert.equal(markup.includes("Заказ недоступен"), unavailable);
    assert.doesNotMatch(markup, /войти заново/i);
  }
});

test("repeat from order history populates the cart from the detailed order endpoint", async () => {
  const f = fixture("ProfileOrdersView");
  await f.repeat();
  assert.deepEqual(f.events, [{ itemsCount: 1, finalPrice: "500" }]);
});

for (const view of ["ProfileOrdersView", "ProfileOrderDetailsView"]) {
  test(view + " dismisses cancellation when the order changes on another device", async () => {
    const f = fixture(view);
    f.open();
    await f.change("cancelled");
    assert.equal(f.dialog(), undefined);
  });
  test(view + " exposes the error instead of covering it with a stale confirmation", async () => {
    const f = fixture(view);
    f.open();
    await f.reject();
    assert.equal(f.dialog(), undefined);
  });
}
