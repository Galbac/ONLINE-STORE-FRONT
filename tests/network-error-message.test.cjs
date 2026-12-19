const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const moduleForTest = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/shared/lib/format/localize-error.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { module: moduleForTest, exports: moduleForTest.exports });
const { localizeErrorMessage } = moduleForTest.exports;

for (const message of ["Failed to fetch", "Load failed", "Network Error", "NetworkError when attempting to fetch resource."]) {
  test("browser network error has a readable Russian message: " + message, () => {
    assert.match(localizeErrorMessage(message), /Проверьте подключение к интернету/);
  });
}
for (const message of ["signal timed out", "The operation was aborted due to timeout"]) {
  test("request timeout has a readable retry message: " + message, () => {
    assert.match(localizeErrorMessage(message), /Сервер не ответил вовремя/);
  });
}
test("business and validation errors retain their meaning", () => {
  assert.equal(localizeErrorMessage("Недостаточно товара на складе"), "Недостаточно товара на складе");
  assert.equal(localizeErrorMessage("Field required"), "Поле обязательно для заполнения.");
});

test("admin requests localize network failures and preserve API details", () => {
  const exports = {};
  const deps = {
    "../lib/format/localize-error": { localizeErrorMessage },
    "../lib/auth-token/logout": {},
    "./endpoints": { API_BASE_URL: "" },
  };
  const source = fs.readFileSync(path.join(__dirname, "../src/shared/api/adminClient.ts"), "utf8");
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, Error, require: name => deps[name] });
  const { getAdminErrorMessage, AdminApiError } = exports;
  assert.match(getAdminErrorMessage(new TypeError("Failed to fetch"), "Ошибка"), /Проверьте подключение к интернету/);
  assert.equal(getAdminErrorMessage(new AdminApiError(409, "Conflict", "Цена изменилась"), "Ошибка"), "Цена изменилась");
  assert.equal(getAdminErrorMessage(new AdminApiError(500, "Internal Server Error"), "Нет данных"), "Нет данных");
});

test("storefront validation retains the server field label and handles incomplete error responses", () => {
  const exports = {};
  const deps = {
    "../lib/format/localize-error": { localizeErrorMessage },
    "./endpoints": { API_BASE_URL: "" },
  };
  const source = fs.readFileSync(path.join(__dirname, "../src/shared/api/client.ts"), "utf8");
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, Error, require: name => deps[name] ?? {} });
  const { ApiError, extractErrorMessage } = exports;
  const message = "Поле «Номер телефона»: обязательно для заполнения";
  for (const [body, expected] of [
    [{ message, detail: [{ msg: "обязательно для заполнения" }] }, message],
    [{ message }, message],
    [{ detail: "Заказ уже отменён", message: "Конфликт" }, "Заказ уже отменён"],
    [{ detail: [{ msg: "Field required" }] }, "Поле обязательно для заполнения."],
    [{ detail: [null] }, "Повторите попытку"],
    [{ detail: [{ msg: {} }] }, "Повторите попытку"],
  ]) {
    assert.equal(extractErrorMessage(new ApiError(400, "Bad Request", body), "Повторите попытку"), expected);
  }
});
