const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const file = path.join(__dirname, "../src/shared/lib/format/reviews.ts");
const reviews = {};
vm.runInNewContext(ts.transpileModule(readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: reviews });

test("счётчик отзывов согласует существительное с количеством", () => {
  for (const [word, counts] of [
    ["отзыв", [1, 21, 101]],
    ["отзыва", [2, 3, 4, 22, 104]],
    ["отзывов", [0, 5, 10, 11, 12, 13, 14, 111, 114]],
  ]) {
    for (const count of counts) assert.equal(reviews.formatReviewCount(count), `${count} ${word}`);
  }
});
