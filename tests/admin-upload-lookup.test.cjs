const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function fixture(lookupId, succeeds = false) {
  const file = { id: 45, url: "/media/old.webp", original_filename: "old.png", mime_type: "image/webp", size: 20, storage_type: "local", entity_type: "other", created_at: "2026-01-01T10:00:00Z" };
  const slots = [null, "other", lookupId, file, null, null, null];
  let cursor = 0;
  const tasks = [];
  const calls = [];
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], next => { slots[i] = next; }]; },
    useEffect() { cursor++; }, useMemo: callback => callback(),
    useTransition() { cursor++; return [false, callback => tasks.push(callback())]; },
  };
  const api = {
    getById: async id => { calls.push(["lookup", id]); if (!succeeds) throw new Error("not found"); return { ...file, id, url: "/media/new.webp", original_filename: "new.png" }; },
    deleteById: async id => { calls.push(["delete", id]); return { message: "Deleted" }; },
  };
  const noop = () => null;
  const imports = {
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
  }).outputText, { module, exports: module.exports, require: name => { assert.ok(name in imports, name); return imports[name]; }, window: { confirm: () => true } });
  function flat(node) {
    if (node == null || typeof node === "boolean") return [];
    if (Array.isArray(node)) return node.flatMap(flat);
    return typeof node === "object" ? [node, ...flat(node.props?.children)] : [String(node)];
  }
  function render() { cursor = 0; return flat(module.exports.AdminUploadsView({ canDelete: true })); }
  return {
    render, calls,
    lookup: async () => {
      const form = render().find(node => node?.type === "form" && flat(node).some(child => child?.props?.["aria-label"] === "Номер файла"));
      form.props.onSubmit({ preventDefault() {} });
      await Promise.all(tasks);
    },
    remove: async () => { await render().find(node => node?.type === "button" && flat(node.props.children).includes("Удалить файл")).props.onClick(); await Promise.all(tasks); },
  };
}

test("failed lookup removes the previous file and its delete action", async () => {
  const f = fixture("999");
  assert.ok(f.render().some(node => node?.type === "button" && node.props.onClick));
  await f.lookup();
  assert.equal(f.render().some(node => node?.type === "button" && node.props.children?.includes?.("Удалить файл")), false);
  assert.equal(f.render().some(node => node?.props?.value === "/media/old.webp"), false);
  assert.deepEqual(f.calls, [["lookup", 999]]);
});

test("invalid lookup ID cannot leave a previous file selected for deletion", async () => {
  const f = fixture("invalid");
  await f.lookup();
  assert.equal(f.render().some(node => node?.props?.value === "/media/old.webp"), false);
  assert.equal(f.calls.length, 0);
});

test("successful lookup selects and deletes the requested file", async () => {
  const f = fixture("66", true);
  await f.lookup();
  assert.ok(f.render().some(node => node?.props?.value === "/media/new.webp"));
  await f.remove();
  assert.deepEqual(f.calls, [["lookup", 66], ["delete", 66]]);
});
