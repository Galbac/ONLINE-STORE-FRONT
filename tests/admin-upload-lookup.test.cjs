const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function fixture(search = "") {
  const file = { id: 45, url: "/media/old.webp", original_filename: "old.png", mime_type: "image/webp", size: 20, storage_type: "local", entity_type: "other", created_at: "2026-01-01T10:00:00Z" };
  const items = [
    { ...file, used_by: ["Категория"] },
    { ...file, id: 66, url: "/media/new.webp", original_filename: "new.png", used_by: [] },
  ];
  const slots = [];
  let cursor = 0;
  const tasks = [];
  const calls = [];
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], next => { slots[i] = next; }]; },
    useEffect(effect) { if (!slots[cursor]) { slots[cursor] = true; effect(); } cursor++; }, useMemo: callback => callback(), useCallback: callback => callback,
    useTransition() { cursor++; return [false, callback => tasks.push(callback())]; },
  };
  const api = {
    getList: async () => ({ items, page: 1, pages: 1, total: items.length }),
    deleteById: async id => { calls.push(["delete", id]); return { message: "Deleted" }; },
  };
  const noop = () => null;
  const imports = {
    "@/shared/config/adminApp": { storefrontOrigin: origin => origin },
    "@/shared/lib/hooks/useLiveReload": { useLiveReload: () => {} },
    "@/shared/ui/pagination": { Pagination: noop, useListRequest: load => react.useEffect(() => tasks.push(load(new AbortController().signal))), useListPagination: () => ({ page: 1, limit: 10, setPage: (page, filters) => calls.push([page, { ...filters }]), changeLimit: noop, searchParams: new URLSearchParams(search) }) },
    "@/shared/ui/action-dialog": { confirmAction: async () => true },
    react, "react/jsx-runtime": require("react/jsx-runtime"), "next/image": { default: noop },
    "lucide-react": new Proxy({}, { get: () => noop }),
    "@/entities/admin-upload": { adminUploadApi: api },
    "@/shared/api": { getStoredAdminAccessToken: () => "test", getAdminErrorMessage: () => "File not found" },
    "@/shared/lib/hooks": { useIsHydrated: () => true },
  };
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/widgets/admin-uploads/ui/AdminUploadsView.tsx"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, { module, exports: module.exports, require: name => { assert.ok(name in imports, name); return imports[name]; }, AbortController, requestAnimationFrame: noop, window: { setTimeout: fn => tasks.push(fn()) } });
  function flat(node) {
    if (node == null || typeof node === "boolean") return [];
    if (Array.isArray(node)) return node.flatMap(flat);
    return typeof node === "object" ? [node, ...flat(node.props?.children)] : [String(node)];
  }
  function render() { cursor = 0; return flat(module.exports.AdminUploadsView({ canDelete: true, initialData: null })); }
  return {
    render, calls,
    load: async () => { render(); await Promise.all(tasks); },
    open: name => render().find(node => node?.type === "button" && flat(node.props.children).includes(name)).props.onClick(),
    remove: async () => { await render().find(node => node?.type === "button" && flat(node.props.children).includes("Удалить файл")).props.onClick(); await Promise.all(tasks); },
  };
}

test("media filters restore from URL and a new purpose resets pagination", () => {
  const f = fixture("entity_type=category&q=apple");
  const select = f.render().find(node => node.props?.["aria-label"] === "Назначение");
  assert.equal(select.props.value, "category");
  assert.equal(f.render().find(node => node.props?.type === "search").props.value, "apple");
  select.props.onChange({ target: { value: "banner" } });
  assert.deepEqual(f.calls, [[1, { entity_type: "banner" }]]);
  const invalid = fixture("entity_type=invalid");
  assert.equal(invalid.render().find(node => node.props?.["aria-label"] === "Назначение").props.value, "");
});

test("media format returns from the URL and clears with the other filters", () => {
  const f = fixture("kind=video&q=film&entity_type=banner");
  const select = f.render().find(node => node.props?.["aria-label"] === "Тип файла");
  assert.equal(select.props.value, "video");
  select.props.onChange({ target: { value: "image" } });
  f.open("Сбросить фильтры");
  assert.deepEqual(f.calls, [[1, { kind: "image" }], [1, { entity_type: "", kind: "", q: "" }]]);
  const invalid = fixture("kind=sound");
  assert.equal(invalid.render().find(node => node.props?.["aria-label"] === "Тип файла").props.value, "");
});

test("media filters do not include a file number lookup", () => {
  const view = fixture().render();
  assert.ok(!view.includes("Открыть по номеру"));
  assert.ok(!view.some(node => node.props?.["aria-label"] === "Номер файла"));
  assert.ok(!view.includes("Найти"));
});

test("changing the search clears the selected file and its delete action", async () => {
  const f = fixture();
  await f.load();
  f.open("new.png");
  assert.ok(f.render().includes("Удалить файл"));
  f.render().find(node => node.props?.type === "search").props.onChange({ target: { value: "old" } });
  assert.ok(!f.render().includes("Удалить файл"));
  assert.ok(!f.render().some(node => node.props?.id === "media-details"));
});

test("gallery cards show details and allow deletion only for the selected unused file", async () => {
  const f = fixture();
  await f.load();
  f.open("old.png");
  assert.ok(f.render().some(node => node.props?.value === "/media/old.webp"));
  assert.ok(!f.render().includes("Удалить файл"));
  f.open("new.png");
  assert.ok(f.render().some(node => node.props?.value === "/media/new.webp"));
  await f.remove();
  assert.deepEqual(f.calls, [["delete", 66]]);
});
