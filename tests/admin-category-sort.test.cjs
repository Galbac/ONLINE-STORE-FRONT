const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function fixture(initialCategories, api = {}) {
  const searchParams = new URLSearchParams();
  const setPage = (page, filters = {}) => {
    searchParams.set("page", String(page));
    for (const [key, value] of Object.entries(filters)) searchParams.set(key, value);
  };
  const state = [];
  let cursor = 0;
  const calls = [];
  const tasks = [];
  const noop = () => null;
  const focus = [];
  const input = { focus: () => focus.push("name"), getBoundingClientRect: () => ({ top: 240, bottom: 284 }) };
  const ref = { current: { querySelector: () => input, scrollIntoView: () => focus.push("scroll") } };
  const viewport = {
    offsetTop: 0, height: 640,
    addEventListener(type, listener) { this[type] = listener; },
    removeEventListener(type) { delete this[type]; },
  };
  let reload;
  const effects = [];
  let effectIndex = 0;
  const imports = {
    "@/shared/lib/hooks/useLiveReload": { useLiveReload: (_, fn) => { reload = fn; } },
    "@/shared/ui/pagination": { Pagination: noop, useListPagination: () => ({
      page: Number(searchParams.get("page")) || 1, limit: 10, searchParams, setPage, changeLimit: noop,
    }) },
    "@/shared/ui/ReadySubmit": { ReadySubmit: "button" },
    "@/shared/lib/useFormChanges": { useFormChanges: () => ({bindings: { ref }, changed: false, submit: handler => handler}), saveInTransition: (start, save) => start(save) },
    "@/shared/ui/catalog-fields": {},
    "@/shared/lib/useUnsavedChanges": { guardNavigation: proceed => proceed() },
    "@/shared/ui/action-dialog": { confirmAction: async () => false },
    react: { useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], value => { state[index] = typeof value === "function" ? value(state[index]) : value; }];
    }, useTransition: () => [false, callback => tasks.push(callback())], useMemo: callback => callback(), useRef: () => ({ current: null }),
    useEffect(effect, deps) {
      const index = effectIndex++;
      const previous = effects[index];
      if (previous && deps.every((dep, i) => dep === previous.deps[i])) return;
      previous?.cleanup?.();
      effects[index] = { deps, cleanup: effect() };
    } },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "lucide-react": new Proxy({}, { get: () => noop }),
    "@/entities/category": { CategoryThumbnail: noop },
    "@/entities/admin-category": { adminCategoryApi: {
      sort: async (payload, token) => calls.push({ payload, token }),
      getById: async id => initialCategories.find(item => item.id === id), ...api,
    } },
    "@/shared/api": { getStoredAdminAccessToken: () => "test-token", getAdminErrorMessage: () => "error" },
    "@/shared/config": { cn: (...args) => args.filter(Boolean).join(" "), STORE_SEO_TITLE: "Магазин" },
  };
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, "../src/widgets/admin-categories/ui/AdminCategoriesView.tsx"), "utf8");
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, {
    module, exports: module.exports,
    window: { visualViewport: viewport }, document: { activeElement: input },
    AbortController,
    FormData: class { constructor(form) { return form; } },
    require: name => { assert.ok(name in imports, name); return imports[name]; },
  });
  function find(value) {
    if (Array.isArray(value)) return value.flatMap(find);
    if (!value?.props) return [];
    return [value, ...find(value.props.children)];
  }
  function render() {
    cursor = 0;
    effectIndex = 0;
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
  const change = (name, value) => render().find(node => node.props.name === name).props.onChange({ target: { value } });
  const editor = () => render().find(node => node.props.onImageChange).props;
  const refresh = data => { initialCategories = data; render(); };
  return { reload: () => reload(), refresh, calls, tasks, row, rows, drop, change, render, searchParams, editor, focus, viewport };
}

const categories = [
  { id: 11, name: "Первая", sort_order: 0, parent_id: null },
  { id: 12, name: "Вторая", sort_order: 1, parent_id: null },
];

test("background category changes update the list without replacing the editor or applying older results", async () => {
  const requests = [];
  const f = fixture(categories, {
    getAll: (token, signal) => new Promise(resolve => requests.push({ token, signal, resolve })),
  });
  f.render();
  f.row(11).props.onEdit(11);
  await Promise.all(f.tasks);
  f.render();
  const old = f.reload();
  const recent = f.reload();
  assert.equal(requests[1].token, "test-token");
  assert.ok(requests[0].signal.aborted);
  requests[1].resolve([{ ...categories[0], name: "Обновлённая" }, categories[1]]);
  await recent;
  requests[0].resolve(categories);
  await old;
  assert.equal(f.row(11).props.category.name, "Обновлённая");
  assert.equal(f.editor().editingCategory.name, "Первая");
});

test("category editor opens on explicit actions and follows the Android keyboard", async () => {
  const f = fixture(categories);
  const create = f.render().find(node => node.type === "button" && node.props.children.includes("Новая категория"));
  assert.deepEqual(f.focus, []);
  create.props.onClick();
  f.render();
  f.render();
  assert.deepEqual(f.focus, ["name", "scroll"]);
  f.row(11).props.onEdit(11);
  await Promise.all(f.tasks);
  assert.equal(f.editor().editingCategory.id, 11);
  f.row(11).props.onEdit(11);
  f.render();
  assert.deepEqual(f.focus, ["name", "scroll", "name", "scroll", "name", "scroll"]);
  f.viewport.resize();
  assert.equal(f.focus.length, 6);
  f.viewport.height = 250;
  f.viewport.resize();
  assert.equal(f.focus.length, 7);
});

test("a duplicate category address does not upload a photo and retry reuses an uploaded file", async () => {
  const items = categories.map(c => ({ ...c, slug: "cat-" + c.id }));
  const updates = [];
  let uploads = 0;
  const f = fixture(items, {
    uploadImage: async () => ({ id: ++uploads }),
    update: async (id, payload) => {
      updates.push(payload.image_id);
      if (updates.length === 1) throw new Error("temporary failure");
      return { ...payload, id };
    },
  });
  f.row(11).props.onEdit(11);
  await Promise.all(f.tasks);
  const data = new FormData();
  data.set("name", "Первая");
  data.set("slug", "cat-12");
  data.set("sort_order", "0");
  f.editor().onImageChange({ name: "category.jpg" });
  async function submit() {
    f.editor().onSubmit({ preventDefault() {}, currentTarget: data });
    await Promise.all(f.tasks);
  }
  await submit();
  assert.equal(uploads, 0);
  assert.match(f.editor().errorMessage, /адрес страницы/i);
  data.set("slug", "cat-11");
  f.editor().onRevalidate(data);
  assert.equal(f.editor().errorMessage, null);
  await submit();
  await submit();
  assert.equal(uploads, 1);
  assert.deepEqual(updates, [1, 1]);
  assert.equal(f.editor().errorMessage, null);
});

test("category filters combine across pages and preserve the full tree for sorting", () => {
  const items = Array.from({ length: 11 }, (_, i) => ({
    id: i + 1, name: "Рыба", slug: "fish-" + i, sort_order: i, is_active: true,
    products_count: 2, image_url: "/fish.webp",
  }));
  const f = fixture([...items, { id: 12, name: "Мёд", slug: "honey", parent_id: 11,
    sort_order: 0, is_active: false, products_count: 0, image_url: null }]);
  f.searchParams.set("page", "2");
  f.change("has_image", "false");
  assert.equal(f.searchParams.get("page"), "1");
  assert.equal(f.rows().length, 1);
  assert.equal(f.row(12).props.depth, 1);
  assert.equal(f.row(12).props.draggable, false);
  f.change("q", " МЕД ");
  f.change("is_active", "false");
  f.change("has_products", "false");
  assert.equal(f.rows().length, 1);
  f.change("q", "HONEY");
  assert.equal(f.rows().length, 1);
  f.change("has_products", "true");
  assert.equal(f.rows().length, 0);
  f.render().find(node => node.type === "button" && node.props.children.includes(" Сбросить")).props.onClick();
  assert.equal(f.rows().length, 10);
  assert.equal(f.row(1).props.draggable, true);
});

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

test("server refresh replaces stale category rows without resetting the active editor", async () => {
  const f = fixture(categories);
  f.row(11).props.onEdit(11);
  await Promise.all(f.tasks);
  const editing = f.editor().editingCategory;
  f.refresh([categories[0], { ...categories[1], name: "Обновлена с телефона", products_count: 3 }]);
  assert.equal(f.row(12).props.category.name, "Обновлена с телефона");
  assert.equal(f.row(12).props.category.products_count, 3);
  assert.equal(f.editor().editingCategory, editing);
  f.refresh([categories[0]]);
  assert.equal(f.row(12), undefined);
});
