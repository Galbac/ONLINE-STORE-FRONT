const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const source = readFileSync(path.join(__dirname, "../src/shared/lib/admin-offer-time.ts"), "utf8");
const subject = {};
vm.runInNewContext(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: subject });

test("an enabled offer starts at the first instant and expires at the exclusive end", () => {
  const offer = { is_active: true, starts_at: "2026-12-31T23:00:00+03:00", ends_at: "2027-01-01T00:00:00+03:00" };
  const start = Date.parse(offer.starts_at);
  const end = Date.parse(offer.ends_at);
  assert.equal(subject.offerStatus(offer, start - 1), "Запланировано");
  assert.equal(subject.offerStatus(offer, start), "Действует");
  assert.equal(subject.offerStatus(offer, end - 1), "Действует");
  assert.equal(subject.offerStatus(offer, end), "Срок истёк");
  assert.equal(subject.offerStatus({ ...offer, is_active: false }, start), "Выключено");
});

test("only global usage blocks an offer for the entire shop", () => {
  const code = { is_active: true, usage_limit: 4, user_usage_limit: 1, usage_count: 3 };
  assert.equal(subject.offerStatus(code, 0), "Действует");
  assert.equal(subject.offerStatus({ ...code, usage_count: 4 }, 0), "Лимит исчерпан");
  assert.equal(subject.offerStatus({ ...code, usage_count: 5 }, 0), "Лимит исчерпан");
  assert.equal(subject.offerStatus({ ...code, usage_limit: null }, 0), "Действует");
});

test("keeping local minutes unchanged preserves seconds and Moscow date across years", () => {
  const previous = "2026-12-31T21:15:32.040Z";
  const form = new FormData();
  assert.equal(subject.offerDateInput(previous), "2027-01-01T00:15");
  form.set("ends_at", "2027-01-01T00:15");
  assert.equal(subject.offerDatePayload(form, "ends_at", previous), previous);
  form.set("ends_at", "2026-12-31T23:15");
  assert.equal(subject.offerDatePayload(form, "ends_at", previous), "2026-12-31T23:15+03:00");
  form.set("ends_at", "");
  assert.equal(subject.offerDatePayload(form, "ends_at", previous), null);
});
