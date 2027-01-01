const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function fixture(confirmed = true, refreshFails = false, updateStatus, status = updateStatus ? "assembled" : "completed") {
  const payment = { id: 8, currency: "RUB", amount: "5000.00", refundable_amount: "3765.44", status: "paid", refund_status: "partial_refunded" };
  const order = { id: 9, order_number: "TEST-9", status, payment, customer: {}, items: [], status_history: [] };
  const calls = [], prompts = [], slots = [];
  let cursor = 0, resets = 0;
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], value => { slots[i] = typeof value === "function" ? value(slots[i]) : value; }];
    },
    useEffect() {},
    useRef(current) { return { current }; },
  };
  const imports = {
    "@/features/weigh-order": {},
    "@/features/address-search": { DeliveryPointLink: () => null },
    "@/shared/ui/ReadySubmit": { ReadySubmit: "button" },
    "@/shared/lib/useFormChanges": { useFormChanges: () => ({bindings: {}, changed: true, submit: handler => handler}), saveInTransition: (start, save) => start(save) },
    "@/shared/ui/thumbnail/Thumbnail": { Thumbnail: "thumbnail" },
    "@/shared/ui/action-dialog": { confirmAction: async prompt => { prompts.push(prompt); return confirmed; } },
    react, "react/jsx-runtime": require("react/jsx-runtime"), "next/link": "link", "lucide-react": {},
    "@/entities/admin-order": { adminOrderApi: { updateStatus, getById: async () => {
      if (refreshFails) throw new Error("offline");
      return { ...order, payment: { ...payment, refundable_amount: "0", refund_status: "refunded" } };
    } } },
    "@/entities/payment": { paymentApi: { refund: async (id, body) => { calls.push({ id, ...body }); return { message: "OK" }; } } },
    "@/shared/api": { getStoredAdminAccessToken: () => "test", getAdminErrorMessage: error => error.message },
    "@/shared/config": { ROUTES: { ADMIN_ORDER_PRINT: () => "/print" } },
    "@/shared/ui": {}, "@/shared/lib/hooks": { useIsHydrated: () => true, useVisibleRefresh: () => false },
    "@/shared/lib/format": new Proxy({}, { get: () => String }),
    "@/shared/lib/format/phone": { formatPhoneMask: String },
  };
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/widgets/admin-order-details/ui/AdminOrderDetailsView.tsx"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText, {
    module, exports: module.exports,
    require: name => { assert.ok(name in imports, name); return imports[name]; },
    window: { confirm: prompt => { prompts.push(prompt); return confirmed; } },
    FormData: class { constructor(form) { this.form = form; } get(name) { return this.form[name]; } },
  });
  function flat(node) {
    if (Array.isArray(node)) return node.flatMap(flat);
    if (!node || typeof node !== "object") return [];
    return [node, ...flat(node.props?.children)];
  }
  const form = (field = "amount") => {
    cursor = 0;
    return flat(module.exports.AdminOrderDetailsView({ initialOrder: order, initialPayment: null }))
      .find(node => node.type === "form" && flat(node).some(el => el.props?.name === field));
  };
  const statusComment = () => flat(form("status")).find(el => el.props?.name === "comment").props;
  return {
    calls, prompts, get resets() { return resets; },
    statusComment,
    cancelButton: () => flat(form("reason")).find(el => el.props?.children === "Отменить заказ"),
    async submitStatus(comment) {
      statusComment().onChange(comment);
      const currentTarget = { status: "ready_for_pickup", comment: statusComment().value };
      form("status").props.onSubmit({ preventDefault() {}, currentTarget });
      await new Promise(resolve => setImmediate(resolve));
    },
    async submit(amount) {
      const currentTarget = { amount, reason: "Тест", reset() { resets++; } };
      await form().props.onSubmit({ preventDefault() {}, currentTarget });
      await new Promise(resolve => setImmediate(resolve));
    },
    disabled: () => flat(form()).find(el => el.type === "fieldset").props.disabled,
  };
}

test("only orders that have not been handed over or cancelled expose the cancellation action", () => {
  for (const status of ["confirmed", "delivering"]) {
    assert.equal(fixture(true, false, undefined, status).cancelButton()?.props.disabled, false, status);
  }
  for (const status of ["delivered", "completed", "cancelled"]) {
    assert.equal(fixture(true, false, undefined, status).cancelButton(), undefined, status);
  }
});

test("a successful status change clears its comment even if the order refresh fails", async () => {
  let sent;
  const f = fixture(true, true, async (id, body) => {
    sent = body.comment;
    return { status: body.status };
  });
  await f.submitStatus("Можно выдавать");
  assert.equal(sent, "Можно выдавать");
  assert.equal(f.statusComment().value, "");
});

test("a rejected status change preserves its comment", async () => {
  const f = fixture(true, false, async () => { throw new Error("offline"); });
  await f.submitStatus("Можно выдавать");
  assert.equal(f.statusComment().value, "Можно выдавать");
});

test("a successful status change preserves the next draft typed during the request", async () => {
  const f = fixture(true, false, async (id, body) => {
    f.statusComment().onChange("Выдано");
    return { status: body.status };
  });
  await f.submitStatus("Можно выдавать");
  assert.equal(f.statusComment().value, "Выдано");
});

test("refund rejects invalid precision, excess, zero and negative amounts before confirmation", async () => {
  const f = fixture();
  for (const amount of ["3765.45", "0", "-1", "1.234", "1e2", "abc"]) await f.submit(amount);
  assert.equal(f.calls.length, 0);
  assert.equal(f.prompts.length, 0);
});

test("cancelling the confirmation never initiates a payment operation", async () => {
  const f = fixture(false);
  await f.submit("12,34");
  assert.match(f.prompts[0], /12\.34.*TEST-9/);
  assert.equal(f.calls.length, 0);
  assert.equal(f.resets, 0);
});

test("empty amount confirms the actual remaining balance and clears the form", async () => {
  const f = fixture();
  await f.submit("");
  assert.match(f.prompts[0], /3765\.44/);
  assert.deepEqual(f.calls, [{ id: 8, amount: "3765.44", expected_available: "3765.44", reason: "Тест" }]);
  assert.equal(f.resets, 1);
  assert.equal(f.disabled(), true);
});

test("a successful partial refund cannot be repeated against stale data if refresh fails", async () => {
  const f = fixture(true, true);
  await f.submit("10,50");
  assert.equal(f.disabled(), true);
  await f.submit("10,50");
  assert.deepEqual(f.calls, [{ id: 8, amount: "10.50", expected_available: "3765.44", reason: "Тест" }]);
});
