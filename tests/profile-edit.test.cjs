const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, imports = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(path.join(__dirname, "../src", file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  vm.runInNewContext(code.outputText, { exports, require: name => imports[name] });
  return exports;
}

const { buildProfileUpdate, profilePhone, validProfilePhone } = load("widgets/profile/model/profileEdit.ts", {
  "@/shared/lib/format/phone": load("shared/lib/format/phone.ts"),
});
const user = { name: "Покупатель", email: "example@example.org", phone: "+79991234567", marketing_consent: true };
const fields = { name: user.name, email: user.email, phone: profilePhone(user.phone) };

test("editing only the name preserves login, phone verification and marketing settings", () => {
  const update = buildProfileUpdate(user, { ...fields, name: "  Елена  ", email: user.email.toUpperCase() });
  assert.deepEqual({ ...update }, { name: "Елена" });
  assert.deepEqual({ ...buildProfileUpdate(user, { ...fields, phone: "8 999 123 45 67" }) }, {});
});

test("clearing an email sends explicit null once, without resending unrelated fields", () => {
  const empty = { ...fields, email: " " };
  assert.deepEqual({ ...buildProfileUpdate(user, empty) }, { email: null });
  assert.deepEqual({ ...buildProfileUpdate({ ...user, email: null }, empty) }, {});
  assert.deepEqual({ ...buildProfileUpdate(user, { ...fields, email: " NEW@example.org " }) }, { email: "new@example.org" });
});

test("a new login is normalized, while incomplete, non-numeric and excessive phone input is rejected", () => {
  for (const phone of ["8 (985) 111-22-33", "+79851112233", "9851112233"]) {
    assert.equal(validProfilePhone(phone, user.phone), true);
    assert.deepEqual({ ...buildProfileUpdate(user, { ...fields, phone }) }, { phone: "+79851112233" });
  }
  for (const phone of ["", "8 (985) 111", "9851112233x", "+798511122334", "+7985+1112233", "+1234567890", "+7123456789"]) {
    assert.equal(validProfilePhone(phone, user.phone), false);
  }
});

test("a stored phone outside the domestic mask remains unchanged while editing another field", () => {
  const phone = "+37412345678";
  assert.equal(profilePhone(phone), phone);
  assert.equal(validProfilePhone(phone, phone), true);
  assert.deepEqual({ ...buildProfileUpdate({ ...user, phone }, { ...fields, phone, name: "Инна" }) }, { name: "Инна" });
});

test("phone mask handles typing, paste and erasing separators without changing the saved number", () => {
  const { handlePhoneInputChange, isValidPhone, normalizePhoneNumber } = load("shared/lib/format/phone.ts");
  for (const raw of ["89991234567", "+79991234567", "9991234567", "8 (999) 123-45-67"]) {
    const pasted = handlePhoneInputChange(raw);
    assert.equal(pasted, "+7 (999) 123-45-67");
    assert.equal(normalizePhoneNumber(pasted), "+79991234567");
    assert.equal(isValidPhone(pasted), true);
  }
  for (const raw of ["9991234567", "89991234567", "79991234567", "+79991234567"]) {
    let value = "";
    for (const char of raw) value = handlePhoneInputChange(value + char, value);
    assert.equal(value, "+7 (999) 123-45-67");
    for (let i = 0; i < 12 && value; i++) value = handlePhoneInputChange(value.slice(0, -1), value);
    assert.equal(value, "");
  }
  assert.equal(handlePhoneInputChange("8121234567"), "+7 (812) 123-45-67");
  assert.equal(handlePhoneInputChange("+7 (812) 123-45-67"), "+7 (812) 123-45-67");
  const current = "+7 (999) 123-45-67";
  assert.equal(handlePhoneInputChange(current.replace("-", ""), current), "+7 (999) 124-56-7");
  assert.equal(handlePhoneInputChange("+79991234567", current), current);
  assert.equal(isValidPhone("+7 (999) 123-45-6"), false);
  assert.equal(normalizePhoneNumber("+7 (999) 123-45-6"), "+7999123456");
});
