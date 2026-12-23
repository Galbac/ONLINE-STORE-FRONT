const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function fixture({ enabled = true, reward = 0, writeText = async () => {}, connect, open } = {}) {
  const slots = [];
  let cursor = 0;
  const effects = [];
  const timers = new Map();
  const initial = [
    { balance: 123, level: "Базовый", cashback_percent: 5, transactions: [] },
    false, null, false, { code: "REF", link: "/register?ref=REF", reward_amount: reward }, null,
  ];
  const react = {
    useState(value) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = index < initial.length ? initial[index] : value;
      return [slots[index], next => { slots[index] = next; }];
    },
    useTransition: () => { cursor++; return [false, callback => callback()]; },
    useRef(value) { const index = cursor++; return slots[index] ??= { current: value }; },
    useEffect(effect) { cursor++; effects.push(effect); },
  };
  const noop = () => null;
  const imports = {
    "@/shared/lib/hooks/useLiveReload": { useLiveReload: () => {} },
    react, "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { default: noop },
    "lucide-react": Object.fromEntries(["ArrowLeft", "CheckCircle2", "Copy", "Send", "Share2", "Sparkles"].map(name => [name, noop])),
    "@/shared/api": { apiClient: { post: connect }, extractErrorMessage: () => "error" },
    "@/shared/api/client": { ensureAccessToken: async () => null },
    "@/shared/config": { ROUTES: { PROFILE: "/profile" } },
    "@/shared/ui": { Button: "button", Container: "section", getStoredAccessToken: () => connect ? "test" : null },
    "@/shared/ui/pagination": { useListPagination: () => ({ page: 1, limit: 10, setPage: noop, changeLimit: noop }) },
    "@/widgets/footer": { Footer: noop },
    "@/entities/settings": { useDynamicStoreInfo: () => ({ settings: { loyalty_program_enabled: enabled } }) },
  };
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/widgets/profile-loyalty/ui/ProfileLoyaltyPage.tsx"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, {
    module, exports: module.exports,
    require: name => { assert.ok(name in imports, name); return imports[name]; },
    navigator: { clipboard: { writeText } }, URL,
    window: { location: { origin: "https://new-shop.example" }, open },
    setTimeout: callback => { const id = timers.size + 1; timers.set(id, callback); return id; },
    clearTimeout: id => timers.delete(id),
  });
  function flatten(node) {
    if (node == null || typeof node === "boolean") return [];
    if (Array.isArray(node)) return node.flatMap(flatten);
    if (typeof node !== "object") return [String(node)];
    return [node, ...flatten(node.props?.children)];
  }
  function render() {
    cursor = 0;
    return flatten(module.exports.ProfileLoyaltyPage());
  }
  return {
    render, timers,
    connect: () => render().find(node => node?.props?.onClick && flatten(node.props.children).includes("Подключить бота")),
    copy: () => render().find(node => node?.props?.onClick && flatten(node.props.children).some(child => typeof child === "string" && child.includes("Скопировать"))),
    text: () => render().filter(node => typeof node === "string").join(" "),
  };
}

test("Telegram link remains available when the browser blocks the popup", async () => {
  const url = "https://t.me/shop_bot?start=test";
  const calls = [];
  const f = fixture({
    connect: async path => {
      assert.equal(path, "/api/profile/telegram/connect");
      return { is_connected: false, connect_url: url, expires_in_seconds: 600 };
    },
    open: (...args) => { calls.push(args); return null; },
  });
  f.connect().props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [[url, "_blank", "noopener,noreferrer"]]);
  const link = f.render().find(node => node?.type === "a" && node.props.href === url);
  assert.equal(link.props.rel, "noopener noreferrer");
  assert.match(f.text(), /Запустить/);
  assert.doesNotMatch(f.text(), /Подключено/);
});

test("Telegram connected in another tab updates locally without opening an empty URL", async () => {
  const f = fixture({
    connect: async () => ({ is_connected: true, connect_url: "", expires_in_seconds: 0 }),
    open: () => assert.fail("unexpected popup"),
  });
  f.connect().props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(f.text(), /Подключено/);
  assert.equal(f.connect(), undefined);
});

test("clipboard rejection never reports success and offers a readable error", async () => {
  const f = fixture({ writeText: async () => { throw new Error("Permission denied"); } });
  await f.copy().props.onClick();
  assert.match(f.text(), /Не удалось скопировать ссылку/);
  assert.doesNotMatch(f.text(), /Скопировано!/);
  assert.equal(f.timers.size, 0);
  assert.equal(f.copy().props.disabled, false);
});

test("copy waits for browser completion, disables repeat click and uses current shop domain", async () => {
  let finish;
  const written = [];
  const f = fixture({ writeText: text => { written.push(text); return new Promise(resolve => { finish = resolve; }); } });
  const completion = f.copy().props.onClick();
  assert.equal(f.copy().props.disabled, true);
  assert.doesNotMatch(f.text(), /Скопировано!/);
  finish();
  await completion;
  assert.deepEqual(written, ["https://new-shop.example"]);
  assert.match(f.text(), /Скопировано!/);
  assert.equal(f.timers.size, 1);
});

test("a rewarded referral preserves its code and resolves against the current origin", async () => {
  let written;
  const f = fixture({ reward: 100, writeText: async value => { written = value; } });
  await f.copy().props.onClick();
  assert.equal(written, "https://new-shop.example/register?ref=REF");
  assert.match(f.text(), /100 бонусов/);
});

test("disabled loyalty retains balance while explaining that earning and spending are paused", () => {
  const f = fixture({ enabled: false });
  assert.match(f.text(), /123/);
  assert.match(f.text(), /Начисление и списание временно отключены/);
  assert.match(f.text(), /Начисление приостановлено/);
  assert.doesNotMatch(f.text(), /Копите бонусы за каждый заказ/);
});
