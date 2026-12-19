const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const password = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/shared/lib/password.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: password });

test("new passwords require 8 characters, a lowercase letter, an uppercase letter and a digit", () => {
  for (const value of ["Short1a", "12345678", "толькоцифры1", "ЗАГЛАВНЫЕ1", "БезЦифрТут"]) {
    assert.equal(password.isValidPassword(value), false);
  }
  for (const value of ["Пароль12", "Abcd1234"]) {
    assert.equal(password.isValidPassword(value), true);
  }
});

for (const succeeds of [true, false]) {
  test(succeeds ? "successful password change clears the revoked browser session" : "failed password change preserves the current browser session", async () => {
    let cleared = 0;
    let cursor = 0;
    const tasks = [];
    const noop = () => null;
    const imports = {
      "@/shared/lib/useFormChanges": { useFormChanges: () => ({bindings: {}, changed: true, submit: handler => handler}), saveInTransition: (start, save) => start(save) },
      "@/shared/lib/password": password,
      react: { useState: initial => [cursor++ === 0 ? { currentPassword: "OldPassword123", newPassword: "NewPassword456", newPasswordConfirm: "NewPassword456" } : initial, noop], useTransition: () => [false, callback => tasks.push(callback())] },
      "react/jsx-runtime": require("react/jsx-runtime"),
      "next/link": { default: noop },
      "lucide-react": new Proxy({}, { get: () => noop }),
      "@/entities/auth": { authApi: { changePassword: async () => { if (!succeeds) throw new Error("Wrong current password"); } } },
      "@/shared/config": { ROUTES: { LOGIN: "/login", PROFILE: "/profile" }, cn: noop },
      "@/shared/api": { extractErrorMessage: () => "error" },
      "@/shared/ui/auth-guard": { getStoredAccessToken: () => "valid", clearStoredAuth: () => { cleared++; } },
    };
    const module = { exports: {} };
    const source = fs.readFileSync(path.join(__dirname, "../src/features/change-password/ui/ChangePasswordForm.tsx"), "utf8");
    vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, {
      module, exports: module.exports,
      require: name => { assert.ok(name in imports, name); return imports[name]; },
      window: { localStorage: { getItem: () => "test-token" }, sessionStorage: { getItem: () => null } },
    });
    function nodes(value) {
      if (Array.isArray(value)) return value.flatMap(nodes);
      if (!value?.props) return [];
      return [value, ...nodes(value.props.children)];
    }
    const form = nodes(module.exports.ChangePasswordForm()).find(node => node.type === "form");
    form.props.onSubmit({ preventDefault() {} });
    await Promise.all(tasks);
    assert.equal(cleared, succeeds ? 1 : 0);
  });
}
