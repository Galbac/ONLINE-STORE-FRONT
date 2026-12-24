const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function load(name) {
  const file = path.join(__dirname, "../src/widgets/profile-addresses", name + ".ts");
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText,
    { exports },
  );
  return exports;
}

const { formatAddress, resolveSelection, deliveryAddressKey, withSavedAddress, withoutAddress } =
  load("addressBook");
const { addressPayload } = load("addressPayload");
const home = Object.freeze({
  id: 1,
  title: "Дом",
  city: "Кизляр",
  street: "Кубанская улица",
  house: "12",
  is_default: true,
  created_at: "2026-01-01T10:00:00Z",
});
const work = Object.freeze({
  ...home,
  id: 2,
  title: "Работа",
  is_default: false,
  created_at: "2026-01-02T10:00:00Z",
});

test("address line preserves the street type and optional building and apartment", () => {
  assert.equal(formatAddress(home), "Кизляр, Кубанская улица, д. 12");
  assert.equal(
    formatAddress({ ...home, street: "проспект Мира", building: "Б", apartment: "4" }),
    "Кизляр, проспект Мира, д. 12, к. Б, кв. 4",
  );
  assert.equal(addressPayload({ ...home, title: "  Работа  " }).title, "Работа");
  assert.equal(addressPayload({ ...home, title: " " }).title, null);
});

test("changing the default updates one entry and keeps the checkout selection", () => {
  const next = withSavedAddress([home, work], { ...work, is_default: true });
  assert.equal(next.length, 2);
  assert.equal(next[0].id, work.id);
  assert.equal(next[1].is_default, false);
  assert.equal(resolveSelection(next, home.id), home.id);
  assert.equal(resolveSelection(next, null), work.id);
});

test("deletion selects a remaining default or clears the checkout location", () => {
  const items = withSavedAddress([home, work], {
    ...work,
    id: 3,
    created_at: "2026-01-03T10:00:00Z",
  });
  const next = withoutAddress(items, home);
  assert.equal(next[0].is_default, true);
  assert.equal(resolveSelection(next, home.id), 3);
  assert.equal(resolveSelection(next, work.id), work.id);
  assert.equal(resolveSelection(withoutAddress(items, work), work.id), home.id);
  assert.equal(resolveSelection(withoutAddress([home], home), home.id), null);
});

test("editing a delivery location invalidates quotes and slots even with the same id", () => {
  const key = deliveryAddressKey(home);
  for (const field of ["city", "street", "house", "building", "apartment"]) {
    assert.notEqual(deliveryAddressKey({ ...home, [field]: "2" }), key);
  }
  assert.equal(deliveryAddressKey({ ...home, title: "Дача", is_default: false }), key);
  assert.equal(deliveryAddressKey(undefined), null);
});

test("preserve the confirmed delivery point and clear both coordinates after moving", () => {
  const location = { latitude: 42.971, longitude: 47.46 };
  const saved = addressPayload({ ...home, ...location });
  assert.equal(saved.latitude, location.latitude);
  assert.equal(saved.longitude, location.longitude);
  assert.equal(addressPayload(home).latitude, null);
  assert.equal(addressPayload(home).longitude, null);
});

test("entrance photo is left untouched, replaced or explicitly removed", () => {
  assert.equal("entrance_photo" in addressPayload(home), false);
  assert.equal(addressPayload({ ...home, photo: "base64" }).entrance_photo, "base64");
  assert.equal(addressPayload({ ...home, photo: null }).entrance_photo, null);
});
