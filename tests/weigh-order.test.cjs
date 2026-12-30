const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const model = {};
const file = path.join(__dirname, "../src/features/weigh-order/model/weight.ts");
vm.runInNewContext(ts.transpileModule(readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: model });

const line = { id: 1895, product_type: "weight", quantity: "1.600", price: "674.91", final_price: "1079.86" };
const slip = { final_price: "1079.86", delivery_price: "0.00", items: [line] };

test("assembly calculates the prepaid difference from each rounded line and accepts a comma", () => {
  for (const value of ["1,45", "1.450"]) {
    const next = model.calculateWeight(slip, { 1895: value });
    assert.equal(next.valid, true);
    assert.equal(next.total, 978.62);
    assert.equal(next.difference, 101.24);
    assert.equal(next.weights[1895], "1.450");
  }
  const same = model.calculateWeight(slip, { 1895: "1.6" });
  assert.equal(same.difference, 0);
  assert.equal(same.valid, true);
  assert.deepEqual(Object.keys(same.weights), []);
});

test("assembly rejects extra weight, invalid precision and incomplete numbers", () => {
  for (const value of ["1.601", "0", "-.1", "1,", "1,1.1", "", "1.0000", "4e-1", "1 1"]) {
    const next = model.calculateWeight(slip, { 1895: value });
    assert.equal(next.valid, false, value);
    assert.ok(next.errors[1895]);
  }
});

test("assembly preserves delivery and promotions and rounds half a kopeck per item", () => {
  const items = [{ ...line, id: 1, quantity: "1", price: "1.01", final_price: "1.01" },
    { ...line, id: 2, quantity: "1", price: "1.01", final_price: "1.01" },
    { id: 3, product_type: "piece" }];
  const values = { 1: "0.500", 2: "0.5", 3: "0.1" };
  const next = model.calculateWeight({ final_price: "52.00", delivery_price: "50.00", items }, values);
  assert.equal(next.total, 51);
  assert.equal(next.difference, 1);
  assert.deepEqual(Object.keys(next.weights), ["1", "2"]);
  assert.equal(model.calculateWeight({ final_price: "51.00", delivery_price: "50.00", items }, values).valid, false);
});
