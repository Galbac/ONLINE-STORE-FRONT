const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const fixture = () => {
  const slots = [];
  let cursor = 0;
  let pending = false;
  let refreshes = 0;
  let nextFrame = 0;
  const frames = new Map();
  const effects = [];
  class Element {
    parentElement = null;
    scrollHeight = 100;
    clientHeight = 100;
    overflowY = "visible";
    blocked = false;
    closest() { return this.blocked ? this : null; }
  }
  const body = new Element();
  const target = new Element();
  target.parentElement = body;
  const window = { scrollY: 0 };
  const react = {
    Suspense: require("react").Suspense,
    useState: initial => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], value => { slots[index] = value; }];
    },
    useRef: initial => {
      const index = cursor++;
      return slots[index] ??= { current: initial };
    },
    useTransition: () => { cursor++; return [pending, callback => { pending = true; callback(); }]; },
    useEffect: (effect, deps) => {
      const index = cursor++;
      const previous = slots[index];
      if (!previous || deps.some((value, i) => value !== previous.deps[i])) {
        previous?.cleanup?.();
        slots[index] = { deps, cleanup: null };
        effects.push(() => { slots[index].cleanup = effect(); });
      }
    },
  };
  const imports = {
    "@/shared/lib/useUnsavedChanges": { guardNavigation: proceed => proceed() },
    react, "react/jsx-runtime": require("react/jsx-runtime"),
    "lucide-react": { Loader2: () => null },
    "next/navigation": { useRouter: () => ({ refresh: () => { refreshes++; } }) },
  };
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/shared/ui/pull-to-refresh/PullToRefresh.tsx"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(source, {
    module, exports: module.exports, require: name => { assert.ok(name in imports, name); return imports[name]; },
    Element, window, document: { body }, getComputedStyle: node => ({ overflowY: node.overflowY }),
    requestAnimationFrame: callback => { const id = ++nextFrame; frames.set(id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
  });
  const render = () => {
    cursor = 0;
    const tree = module.exports.PullToRefresh({ children: "Page content" });
    while (effects.length) effects.shift()();
    return tree;
  };
  const start = (count = 1) => render().props.onTouchStart({ target, touches: Array.from({ length: count }, () => ({ clientX: 0, clientY: 0 })) });
  const move = (x, y) => render().props.onTouchMove({ touches: [{ clientX: x, clientY: y }] });
  return {
    render, start, move, target, window, frames,
    end: () => render().props.onTouchEnd(),
    cancel: () => render().props.onTouchCancel(),
    finish: () => { pending = false; render(); },
    frame: () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback()); },
    unmount: () => slots.forEach(slot => slot?.cleanup?.()),
    get refreshes() { return refreshes; },
  };
};

test("one deliberate downward pull refreshes once and follows actual transition completion", () => {
  const f = fixture();
  const initialPageKey = f.render().props.children[1].key;
  f.start(); f.move(0, 180); f.end(); f.end();
  assert.equal(f.refreshes, 1);
  assert.notEqual(f.render().props.children[1].key, initialPageKey);
  assert.equal(f.render().props.children[0].props.style.opacity, 1);
  f.finish();
  assert.equal(f.render().props.children[0].props.style.opacity, 0);
});

test("short pulls and cancelled gestures never refresh", () => {
  const f = fixture();
  const initialPageKey = f.render().props.children[1].key;
  f.start(); f.move(0, 20); f.end();
  f.start(); f.move(0, 180); f.cancel(); f.end();
  assert.equal(f.refreshes, 0);
  assert.equal(f.render().props.children[1].key, initialPageKey);
});

test("horizontal carousel gestures cannot become a page refresh", () => {
  const f = fixture();
  f.start(); f.move(130, 10); f.move(130, 250); f.end();
  assert.equal(f.refreshes, 0);
});

test("forms, buttons and modal controls are excluded from pull to refresh", () => {
  const f = fixture();
  f.target.blocked = true;
  f.start(); f.move(0, 180); f.end();
  assert.equal(f.refreshes, 0);
});

test("scrolling a nested list does not refresh the whole page", () => {
  const f = fixture();
  f.target.overflowY = "auto";
  f.target.scrollHeight = 500;
  f.start(); f.move(0, 180); f.end();
  assert.equal(f.refreshes, 0);
});

test("multi-touch and page scrolling do not refresh", () => {
  const f = fixture();
  f.start(2); f.move(0, 180); f.end();
  f.window.scrollY = 30;
  f.start(); f.move(0, 180); f.end();
  f.window.scrollY = 0;
  f.start(); f.window.scrollY = 10; f.move(0, 180); f.end();
  assert.equal(f.refreshes, 0);
});

test("touch updates share one animation frame and the indicator does not change content height", () => {
  const f = fixture();
  f.start(); f.move(0, 30); f.move(0, 180);
  assert.equal(f.frames.size, 1);
  f.frame();
  const indicator = f.render().props.children[0];
  assert.ok(indicator.props.className.includes("absolute"));
  assert.equal(indicator.props.style.height, undefined);
  assert.equal(indicator.props.style.transform, "translate3d(-50%, 35px, 0)");
  f.move(0, 190);
  f.unmount();
  assert.equal(f.frames.size, 0);
});
