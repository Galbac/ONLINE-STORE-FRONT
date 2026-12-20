const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function fixture(initialCategories) {
  const state = [];
  let cursor = 0;
  const calls = [];
  const tasks = [];
  const noop = () => null;
  const imports = {
    "@/shared/ui/pagination": { Pagination: noop, useListPagination: () => ({ page: 1, limit: 10, setPage: noop, changeLimit: noop }) },
    "@/shared/lib/useFormChanges": { useFormChanges: () => ({bindings: {}, changed: false, submit: handler => handler}), saveInTransition: (start, save) => start(save) },
    "@/shared/ui/catalog-fields": {},
    "@/shared/lib/useUnsavedChanges": { guardNavigation: proceed => proceed() },
    "@/shared/ui/action-dialog": { confirmAction: async () => false },
    react: { useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], value => { state[index] = value; }];
    }, useTransition: () => [false, callback => tasks.push(callback())], useMemo: callback => callback(), useRef: () => ({ current: null }), useEffect: noop },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "lucide-react": new Proxy({}, { get: () => noop }),
    "@/entities/category": { CategoryThumbnail: noop },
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
  function find(value) {
    if (Array.isArray(value)) return value.flatMap(find);
    if (!value?.props) return [];
    return [value, ...find(value.props.children)];
  }
  function render() {
    cursor = 0;
    return find(module.exports.AdminCategoriesView({ initialCategories, canDelete: true }));
  }
  const rows = () => render().filter(value => value.props.category);
  const row = id => rows().find(value => value.props.category.id === id);
  async function drop(id, targetId, position) {
    row(id).props.onDragStart(id);
    if (targetId === null) render().find(node => node.props.onDrop && !node.props.category).props.onDrop({ preventDefault: noop });
    else row(targetId).props.onDrop({ id: targetId, position });
    await Promise.all(tasks);
  }
  return { calls, tasks, row, rows, drop };
}

const categories = [
  { id: 11, name: "Первая", sort_order: 0, parent_id: null },
  { id: 12, name: "Вторая", sort_order: 1, parent_id: null },
];

test("moving a category sends the backend category_id contract and preserves its parent", async () => {
  const { row, calls, tasks } = fixture(categories);
  const node = row(12);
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

test("dragging rows before and after a sibling keeps subcategories with the parent", async () => {
  const { rows, drop, calls } = fixture([...categories, { id: 13, name: "Дочерняя", sort_order: 0, parent_id: 11 }]);
  const order = () => Array.from(rows(), item => item.props.category.id);
  assert.deepEqual(order(), [11, 13, 12]);
  await drop(11, 12, "after");
  assert.deepEqual(order(), [12, 11, 13]);
  await drop(11, 12, "before");
  assert.deepEqual(order(), [11, 13, 12]);
  assert.equal(calls[0].payload.items.find(item => item.category_id === 13).parent_id, 11);
});

test("nesting a row prevents cycles and allows returning to the top level", async () => {
  const { row, drop, calls } = fixture(categories);
  await drop(12, 11, "inside");
  assert.equal(row(12).props.depth, 1);
  assert.equal(row(12).props.category.parent_id, 11);
  await drop(11, 12, "inside");
  assert.equal(calls.length, 1);
  await drop(12, null, "inside");
  assert.equal(row(12).props.depth, 0);
  assert.equal(row(12).props.category.parent_id, null);
  assert.equal(calls.length, 2);
});
