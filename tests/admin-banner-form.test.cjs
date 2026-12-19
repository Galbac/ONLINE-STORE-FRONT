const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function fixture(confirmed) {
  const banner = { id: 45, title: "Баннер", bg_color: "#059669", sort_order: 0, is_active: true };
  const state = [1, false, true, [banner], true, banner.title, "", "", "/catalog", banner.bg_color, 0, "", true, 45, null];
  const calls = [];
  const tasks = [];
  let cursor = 0;
  const noop = () => null;
  const imports = {
    "@/shared/lib/useFormChanges": { useFormChanges: () => ({bindings: {}, changed: true, submit: handler => handler}), saveInTransition: (start, save) => start(save) },
    "@/shared/lib/useUnsavedChanges": { guardNavigation: proceed => proceed() },
    "@/shared/ui/action-dialog": { confirmAction: async () => confirmed },
    react: { useState: initial => { const slot = cursor++; if (!(slot in state)) state[slot] = initial; return [state[slot], value => { state[slot] = value; }]; }, useTransition: () => [false, callback => tasks.push(callback())], useCallback: callback => callback, useEffect: noop },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "lucide-react": new Proxy({}, { get: () => noop }),
    "@/shared/ui": { Button: noop },
    "@/shared/ui/pagination": { Pagination: noop, useListPagination: () => ({ page: 1, limit: 10, setPage: noop, changeLimit: noop }) },
    "@/shared/api": { getStoredAdminAccessToken: () => "test-token", getAdminErrorMessage: () => "error", adminApiClient: { delete: async url => calls.push(url), get: async () => ({ items: [], pages: 0 }) } },
  };
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, "../src/app/(admin-panel)/admin/banners/page.tsx"), "utf8");
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, {
    module, exports: module.exports,
    require: name => { assert.ok(name in imports, name); return imports[name]; },
    window: { confirm: () => confirmed },
  });
  const render = () => { cursor = 0; return module.exports.default(); };
  function nodes(value) {
    if (Array.isArray(value)) return value.flatMap(nodes);
    if (!value?.props) return [];
    return [value, ...nodes(value.props.children)];
  }
  return { calls, render, nodes, remove: async () => { await nodes(render()).find(e => e.props["aria-label"] === "Удалить Баннер").props.onClick(); await Promise.all(tasks); } };
}

test("cancelled banner deletion never calls the API", async () => {
  const f = fixture(false);
  await f.remove();
  assert.equal(f.calls.length, 0);
});

test("deleting the banner being edited closes its obsolete form", async () => {
  const f = fixture(true);
  await f.remove();
  assert.deepEqual(f.calls, ["/api/admin/banners/45"]);
  assert.equal(f.nodes(f.render()).some(e => e.type === "form"), false);
});

test("every banner form input has an associated label", () => {
  const f = fixture(true);
  const elements = f.nodes(f.render());
  const form = elements.find(e => e.type === "form");
  function visit(node, insideLabel = false) {
    if (Array.isArray(node)) return node.forEach(child => visit(child, insideLabel));
    if (!node?.props) return;
    if (node.type === "input") assert.ok(insideLabel || (node.props.id && elements.some(label => label.type === "label" && label.props.htmlFor === node.props.id)), node.props.placeholder || node.props.name);
    visit(node.props.children, insideLabel || node.type === "label");
  }
  visit(form);
});

test("whitespace-only banner title displays a validation error", () => {
  const f = fixture(true);
  f.nodes(f.render()).find(e => e.props.id === "banner-title").props.onChange({ target: { value: "   " } });
  f.nodes(f.render()).find(e => e.type === "form").props.onSubmit({ preventDefault() {} });
  assert.ok(f.nodes(f.render()).some(e => e.props.children === "Введите заголовок баннера."));
  assert.equal(f.calls.length, 0);
});
