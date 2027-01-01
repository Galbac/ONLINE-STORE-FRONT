const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, imports = {}, globals = {}) {
  const source = fs.readFileSync(path.join(__dirname, "../src", file), "utf8");
  const exports = {};
  const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX };
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions }).outputText, {
    exports, require: name => imports[name], ...globals,
  });
  return exports;
}

const phone = load("shared/lib/format/phone.ts");

test("создание и вход сотрудника допускают только номера с 5–15 цифрами", () => {
  for (const text of ["", "+7 (994) ", "номер", "12345abc", "+1234567890123456"]) {
    assert.equal(phone.isStaffPhone(text), false);
  }
  for (const text of ["12345", "+7 (999) 123-45-67", "8 999 123 45 67", "+123456789012345"]) {
    assert.equal(phone.isStaffPhone(text), true);
  }
});

function fixture() {
  const state = [], calls = [];
  let cursor = 0, task, focused;
  function useState(initial) {
    const i = cursor++;
    if (!(i in state)) state.push(initial);
    return [state[i], value => { state[i] = typeof value === "function" ? value(state[i]) : value; }];
  }
  class Input {
    constructor(name) { this.name = name; }
    focus() { focused = this.name; }
  }
  const { AdminLoginForm } = load("features/login-admin/ui/AdminLoginForm.tsx", {
    react: { useState, useEffect: effect => effect(), useTransition: () => [false, fn => { task = fn(); }] },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "@/shared/config": { cn: () => "" },
    "lucide-react": {},
    "@/shared/api": { AdminApiError: class extends Error {} },
    "@/shared/lib/format/phone": phone,
    "@/entities/admin-auth": { adminAuthApi: { login: async data => { calls.push(data); throw new Error(); } } },
  }, { window: { location: { search: "" } }, URLSearchParams, HTMLInputElement: Input });
  function render() { cursor = 0; return AdminLoginForm().props; }
  function find(node, predicate) {
    if (Array.isArray(node)) {
      for (const child of node) {
        const hit = find(child, predicate);
        if (hit) return hit;
      }
    } else if (node?.props) {
      return predicate(node.props) ? node.props : find(node.props.children, predicate);
    }
    return null;
  }
  const field = name => find(render().children, props => props.name === name);
  render();
  return {
    calls, field, focused: () => focused, error: () => find(render().children, props => props.role === "alert"),
    type(name, text) {
      for (const char of text) {
        const input = field(name);
        input.onChange({ target: { value: input.value + char } });
      }
    },
    async submit() {
      render().onSubmit({ preventDefault() {}, currentTarget: { elements: { namedItem: name => new Input(name) } } });
      await task;
    },
  };
}

test("admin login focuses only the missing field and clears the error after correction", async () => {
  const f = fixture();
  await f.submit();
  assert.equal(f.focused(), "login");
  assert.equal(f.field("login")["aria-invalid"], true);
  assert.equal(f.field("password")["aria-invalid"], false);
  f.type("login", "123user@example.com");
  assert.equal(f.error(), null);
  await f.submit();
  assert.equal(f.focused(), "password");
  assert.equal(f.field("login")["aria-invalid"], false);
  assert.equal(f.field("password")["aria-invalid"], true);
  f.type("password", "test");
  assert.equal(f.error(), null);
  assert.equal(f.calls.length, 0);
});

test("admin login keeps numeric email prefixes, normalizes phones and rejects mixed input", async () => {
  for (const [input, expected] of [
    ["123user+tag@EXAMPLE.com", "123user+tag@example.com"],
    ["79990000001@example.com", "79990000001@example.com"],
    ["8 (999) 123-45-67", "+79991234567"],
    ["+7 (999) 123-45-67", "+79991234567"],
    ["9991234567", "+79991234567"],
    ["Admin", "admin"],
    ["123bad4567890", undefined],
  ]) {
    const f = fixture();
    f.type("login", input);
    f.type("password", "test");
    await f.submit();
    assert.equal(f.calls[0]?.login, expected, input);
    assert.ok(f.error());
    f.type("login", "a");
    assert.equal(f.error(), null);
  }
});

test("ссылки на витрину из админки используют адрес магазина", () => {
  const { storefrontOrigin } = load("shared/config/adminApp.ts");
  assert.equal(storefrontOrigin("https://admin.pobedakiz.ru"), "https://pobedakiz.ru");
  for (const origin of ["https://pobedakiz.ru", "http://localhost:3000"]) {
    assert.equal(storefrontOrigin(origin), origin);
  }
});
