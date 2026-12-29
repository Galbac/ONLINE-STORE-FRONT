const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function guard(askToSave) {
  const cleanups = [];
  const window = new EventTarget();
  const imports = {
    react: {
      useRef: current => ({ current }),
      useLayoutEffect: effect => cleanups.push(effect()),
    },
    "@/shared/ui/action-dialog": { askToSave },
  };
  const exports = {};
  const code = fs.readFileSync(path.join(__dirname, "../src/shared/lib/useUnsavedChanges.ts"), "utf8");
  vm.runInNewContext(ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, window, require: name => imports[name] });
  return { ...exports, window, unmount: () => cleanups.forEach(cleanup => cleanup?.()) };
}

test("refresh warns only while an unsaved editor is mounted", () => {
  const editor = guard(assert.fail);
  const refresh = () => editor.window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  editor.useUnsavedChanges(false, assert.fail);
  assert.equal(refresh(), true);
  editor.useUnsavedChanges(true, assert.fail);
  assert.equal(refresh(), false);
  editor.unmount();
  assert.equal(refresh(), true);
});

test("unchanged and unmounted editors do not block navigation", async () => {
  const editor = guard(() => assert.fail("unexpected prompt"));
  editor.useUnsavedChanges(false, assert.fail);
  assert.equal(await editor.confirmNavigation(), true);
  editor.useUnsavedChanges(true, assert.fail);
  editor.unmount();
  assert.equal(await editor.confirmNavigation(), true);
});

test("stay and discard never submit the form", async () => {
  let leave = false;
  const editor = guard(async () => leave);
  editor.useUnsavedChanges(true, () => assert.fail("unexpected save"));
  assert.equal(await editor.confirmNavigation(), false);
  leave = true;
  assert.equal(await editor.confirmNavigation(), true);
});

test("one dialog waits for all saves and a rejected form prevents navigation", async () => {
  let finish;
  let prompts = 0;
  let second = 0;
  const editor = guard(save => { prompts++; return save(); });
  editor.useUnsavedChanges(true, () => new Promise(resolve => { finish = resolve; }));
  editor.useUnsavedChanges(true, async () => { second++; return false; });
  const result = editor.confirmNavigation();
  assert.equal(await editor.confirmNavigation(), false);
  assert.equal(prompts, 1);
  assert.equal(second, 0);
  finish(true);
  assert.equal(await result, false);
  assert.equal(second, 1);
});

test("retry after validation succeeds and proceeds exactly once", async () => {
  let valid = false;
  const editor = guard(save => save());
  editor.useUnsavedChanges(true, async () => valid);
  let visits = 0;
  editor.guardNavigation(() => visits++);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(visits, 0);
  valid = true;
  editor.guardNavigation(() => visits++);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(visits, 1);
});
