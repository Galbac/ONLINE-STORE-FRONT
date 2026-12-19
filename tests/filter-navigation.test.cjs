const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, imports, context = {}) {
  const exports = {};
  const source = readFileSync(path.join(__dirname, "../src", file), "utf8");
  const compiled = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  });
  vm.runInNewContext(compiled.outputText, {
    exports, ...context, require: name => {
      if (name === "react/jsx-runtime") return require(name);
      assert.ok(name in imports, name);
      return imports[name];
    },
  });
  return exports;
}

test("a new server filter, sort order or page preserves the result boundary", () => {
  const params = new URLSearchParams({ q: "молоко" });
  const { QueryResults } = load("shared/ui/query-results/QueryResults.tsx", {
    react: require("react"), "next/navigation": { useSearchParams: () => params },
  });
  const render = () => QueryResults({ children: "Список" });
  const initial = render().key;
  assert.equal(render().key, initial);
  for (const [name, value] of [["sort", "price_desc"], ["page", "2"], ["is_available", "false"]]) {
    params.set(name, value);
    assert.equal(render().key, initial);
    assert.equal(render().props.children, "Список");
    params.delete(name);
    assert.equal(render().key, initial);
  }
});

test("admin search keeps false filters, resets pagination and restores the text cursor", () => {
  const pushes = [];
  const effects = [];
  const action = "/admin/products";
  const window = { location: { pathname: action, search: "?page=4" }, addEventListener() {} };
  const document = { body: {} };
  class HTMLInputElement {
    name = "q";
    selectionStart = 2;
    selectionEnd = 3;
    focus() { document.activeElement = this; }
    setSelectionRange(start, end) { this.range = [start, end]; }
  }
  const form = { elements: { namedItem: () => restored } };
  const original = Object.assign(new HTMLInputElement(), { form });
  const restored = new HTMLInputElement();
  document.activeElement = original;
  const { AdminAutoFiltersForm } = load("shared/ui/admin-filters/AdminAutoFiltersForm.tsx", {
    react: {
      useEffect: effect => effects.push(effect),
      useId: () => "filters",
      useState: initial => [initial, () => {}],
      useRef: () => ({ current: null }),
      useTransition: () => [false, fn => fn()],
    },
    "next/navigation": { useSearchParams: () => new URLSearchParams(window.location.search), useRouter: () => ({ push: url => pushes.push(url) }) },
    "next/link": { default: () => null }, "lucide-react": {}, "@/shared/config/cn": { cn: () => "" },
  }, {
    window, document, HTMLInputElement, URLSearchParams, performance: { getEntriesByType: () => [] },
    FormData: class extends URLSearchParams {
      constructor() { super({ page: "4", q: "  сок  ", in_stock: "false", category_id: "" }); }
    },
  });
  function render() {
    const tree = AdminAutoFiltersForm({ action, children: "Фильтры" });
    tree.props.ref.current = form;
    effects.splice(0).forEach(effect => effect());
    return tree;
  }
  render().props.onSubmit({ preventDefault() {} });
  assert.equal(pushes.length, 1);
  const url = new URL(pushes[0], "http://localhost:3000");
  assert.deepEqual(Object.fromEntries(url.searchParams), { page: "1", q: "сок", in_stock: "false" });
  window.location.search = url.search;
  document.activeElement = document.body;
  render().props.onSubmit({ preventDefault() {} });
  assert.equal(document.activeElement, restored);
  assert.deepEqual(restored.range, [2, 3]);
  assert.equal(pushes.length, 1);
});

test("catalog keeps its loading control only while there are more pages", () => {
  const react = require("react");
  const { CatalogProductFeed } = load("widgets/catalog/ui/CatalogProductFeed.tsx", {
    react, "lucide-react": {}, "@/entities/product": {}, "@/features/catalog-product-actions": {},
    "@/shared/config": { cn: (...parts) => parts.join(" ") }, "@/shared/ui": {},
  });
  const render = page => require("react-dom/server").renderToStaticMarkup(
    react.createElement(CatalogProductFeed, {
      initialProducts: { items: [], page, pages: 2 }, params: {}, viewMode: "grid",
      cartProductIds: [], favoriteProductIds: [],
    }),
  );
  assert.match(render(1), /Показать ещё/);
  assert.doesNotMatch(render(2), /role="status"|Показать ещё/);
});

test("guest catalog skips personal requests and only a 401 can substitute empty data", async () => {
  const { fallbackOnUnauthorized } = load("shared/api/authOptional.ts", {
    "./client": { isApiErrorStatus: (error, status) => error.status === status },
  });
  const calls = [];
  const getPersonal = async token => {
    calls.push(token);
    return ["product"];
  };
  const empty = [];
  assert.equal(await fallbackOnUnauthorized(undefined, getPersonal, empty), empty);
  assert.equal(await fallbackOnUnauthorized("", getPersonal, empty), empty);
  assert.deepEqual(calls, []);
  assert.deepEqual(await fallbackOnUnauthorized("signed", getPersonal, empty), ["product"]);
  assert.deepEqual(calls, ["signed"]);
  assert.equal(await fallbackOnUnauthorized("revoked", async () => { throw { status: 401 }; }, empty), empty);
  const failure = Object.assign(new Error("Unavailable"), { status: 503 });
  await assert.rejects(fallbackOnUnauthorized("signed", async () => { throw failure; }, empty), failure);
});


test("catalog fields keep manual slugs and reject invalid numeric input", () => {
  class HTMLInputElement {
    value = "";
    dataset = {};
    setCustomValidity(message) { this.error = message; }
  }
  const { fillSlug, numberProps } = load("shared/ui/catalog-fields.tsx", {
    react: require("react"), "next/image": { default: () => null },
  }, { HTMLInputElement });
  const slug = new HTMLInputElement();
  const rename = value => fillSlug({ target: { value, form: { elements: { namedItem: () => slug } } } });
  rename("Яблоки Гала");
  assert.equal(slug.value, "yabloki-gala");
  rename("Яблоки Гала 2");
  assert.equal(slug.value, "yabloki-gala-2");
  slug.value = "custom";
  rename("Яблоки");
  assert.equal(slug.value, "custom");
  const field = new HTMLInputElement();
  for (const [name, raw, expected] of [
    ["sort_order", "9!", "9"], ["price", "129,90ы", "129.90"],
    ["old_price", "текст", ""], ["quantity_step", "0.125", "0.125"],
  ]) {
    field.value = raw;
    numberProps(name).onInput({ currentTarget: field });
    assert.equal(field.value, expected);
  }
  field.value = "0";
  numberProps("min_quantity").onInput({ currentTarget: field });
  assert.ok(field.error);
});
