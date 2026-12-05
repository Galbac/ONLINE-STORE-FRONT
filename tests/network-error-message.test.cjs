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
