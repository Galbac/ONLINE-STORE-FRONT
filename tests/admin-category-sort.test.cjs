const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

test("moving a category sends the backend category_id contract and preserves its parent", async () => {
  const calls = [];
  const tasks = [];
  const noop = () => null;
  const imports = {
    "@/shared/ui/pagination": { Pagination: noop, useListPagination: () => ({ page: 1, limit: 10, setPage: noop, changeLimit: noop }) },
    "@/shared/lib/useFormChanges": { useFormChanges: () => ({bindings: {}, changed: true, submit: handler => handler}), saveInTransition: (start, save) => start(save) },
    "@/shared/ui/catalog-fields": {},
    "@/shared/lib/useUnsavedChanges": { guardNavigation: proceed => proceed() },
    "@/shared/ui/action-dialog": { confirmAction: async () => false },
    react: { useState: initial => [initial, noop], useTransition: () => [false, callback => tasks.push(callback())], useMemo: callback => callback(), useRef: () => ({ current: null }), useEffect: noop },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "lucide-react": new Proxy({}, { get: () => noop }),
    "@/entities/admin-category": { adminCategoryApi: { sort: async (payload, token) => calls.push({ payload, token }) } },
    "@/shared/api": { getStoredAdminAccessToken: () => "test-token", getAdminErrorMessage: () => "error" },
    "@/shared/config": { cn: (...args) => args.filter(Boolean).join(" ") },
  };
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, "../src/widgets/admin-categories/ui/AdminCategoriesView.tsx"), "utf8");
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, {
    module, exports: module.exports,
    require: name => { assert.ok(name in imports, name); return imports[name]; },
  });
  const tree = module.exports.AdminCategoriesView({ initialCategories: [
    { id: 11, name: "Первая", sort_order: 0, parent_id: null },
    { id: 12, name: "Вторая", sort_order: 1, parent_id: null },
  ] });
  function find(value) {
    if (Array.isArray(value)) return value.flatMap(find);
    if (!value?.props) return [];
    return [value, ...find(value.props.children)];
  }
  const node = find(tree).find(value => value.props.category?.id === 12);
  assert.ok(node);
  node.props.onMoveWithinParent(12, "up");
  await Promise.all(tasks);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].token, "test-token");
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0].payload)), { items: [
    { category_id: 11, parent_id: null, sort_order: 1 },
    { category_id: 12, parent_id: null, sort_order: 0 },
  ] });
});
