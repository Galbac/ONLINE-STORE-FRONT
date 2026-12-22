const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function load(name, imports) {
  const file = path.join(__dirname, "../src/widgets/admin-address-search", name + ".ts");
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, require: id => imports[id] });
  return exports;
}

const api = load("api", { "@/shared/api": { API_ENDPOINTS: { ADMIN: {} } } });
const { chain, changes, switchProvider } = load("presentation", { "./api": api });
const original = Object.freeze({ primary: "photon", first: "dadata", second: "yandex", automatic: true });

test("selecting an existing provider swaps its position without duplicates", () => {
  const route = switchProvider(original, "primary", "yandex");
  assert.deepEqual([...chain(route)], ["yandex", "dadata", "photon"]);
  assert.deepEqual([...chain(switchProvider(route, "second", "dadata"))], ["yandex", "photon", "dadata"]);
  assert.deepEqual([...chain(switchProvider(original, "first", "yandex"))], ["photon", "yandex", "dadata"]);
});

test("a disabled or absent first reserve cannot leave an active second reserve", () => {
  const single = switchProvider(original, "first", null);
  assert.equal(single.second, null);
  assert.deepEqual([...chain(switchProvider(single, "second", "yandex"))], ["photon"]);
  assert.deepEqual([...chain({ ...original, automatic: false })], ["photon"]);
});

test("audit descriptions show only changed channels and slots", () => {
  const previous = { website: original, admin: original };
  const current = { ...previous, admin: switchProvider(original, "second", null) };
  assert.deepEqual([...changes({ previous, current })], ["Админка · Резерв 2 · Яндекс → Нет"]);
  assert.equal(changes({ previous: null, current }).length, 2);
});
