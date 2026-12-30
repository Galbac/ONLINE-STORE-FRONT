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

test("adding a copy button does not make reverted form values look unsaved", () => {
  const layoutEffects = [];
  let changed;
  class HTMLInputElement {
    type = "checkbox";
    checked = true;
  }
  const { useFormChanges } = load("shared/lib/useFormChanges.ts", {
    "./useUnsavedChanges": { useUnsavedChanges() {} },
    react: {
      useRef: current => ({ current }),
      useState: initial => [initial, value => { changed = value; }],
      useLayoutEffect: callback => { layoutEffects.push(callback); },
    },
  }, { HTMLInputElement, HTMLSelectElement: class {}, HTMLTextAreaElement: class {}, queueMicrotask: fn => fn() });
  const { bindings } = useFormChanges({});
  const field = new HTMLInputElement();
  bindings.ref.current = { elements: [field] };
  layoutEffects.forEach(effect => effect());
  bindings.ref.current.elements.push({ type: "button" });
  field.checked = false;
  bindings.onChange();
  assert.equal(changed, true);
  field.checked = true;
  bindings.onChange();
  assert.equal(changed, false);
});

test("admin date filters allow open and same-day ranges and explain invalid dates", () => {
  const { dateFilterError } = load("app/(admin-panel)/admin/dateFilterError.ts", {});
  const check = (date_from, date_to) => dateFilterError({ date_from, date_to });
  for (const range of [
    ["", ""], ["2024-02-29", ""], ["", "2026-01-01"],
    ["2026-12-27", "2026-12-27"], ["2026-12-31", "2027-01-01"],
  ]) assert.equal(check(...range), undefined);
  assert.match(check("2026-12-27", "2026-12-26"), /начала.*позже.*окончания/);
  for (const date of ["2026-02-29", "2026-13-01", "0000-01-01", "abc", "2026-1-1"]) {
    assert.match(check(date, ""), /дату начала/);
    assert.match(check("", date), /дату окончания/);
  }
});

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

test("admin search keeps newer input and its debounce when a previous response arrives", () => {
  const pushes = [];
  const effects = [];
  const refs = [];
  const state = [];
  let hook;
  let timer;
  const action = "/admin/products";
  const window = { location: { pathname: action, search: "?page=4" }, addEventListener() {} };
  const form = { page: "4", q: "  сок  ", in_stock: "false", category_id: "" };
  const { AdminAutoFiltersForm } = load("shared/ui/admin-filters/AdminAutoFiltersForm.tsx", {
    "@/shared/lib/useUnsavedChanges": { guardNavigation: proceed => proceed() },
    react: {
      useEffect: () => {},
      useLayoutEffect: effect => effects.push(effect),
      useId: () => "filters",
      useState: initial => {
        const index = hook++;
        state[index] ??= initial;
        return [state[index], update => { state[index] = update(state[index]); }];
      },
      useRef: initial => refs[hook++] ??= { current: initial },
      useTransition: () => [false, fn => fn()],
    },
    "next/navigation": { useSearchParams: () => new URLSearchParams(window.location.search), useRouter: () => ({ push: url => pushes.push(url) }) },
    "next/link": { default: () => null }, "lucide-react": {}, "@/shared/config/cn": { cn: () => "" },
  }, {
    window, URLSearchParams, FormData: URLSearchParams,
    setTimeout: callback => timer = callback,
    clearTimeout: () => { timer = null; },
  });
  function render() {
    hook = 0;
    const tree = AdminAutoFiltersForm({ action, children: "Фильтры" });
    tree.props.ref.current = form;
    effects.splice(0).forEach(effect => effect());
    return tree;
  }
  const initial = render();
  initial.props.onSubmit({ preventDefault() {} });
  const url = new URL(pushes[0], "http://localhost:3000");
  assert.deepEqual(Object.fromEntries(url.searchParams), { page: "1", q: "сок", in_stock: "false" });

  form.q = "";
  initial.props.onInput({ target: { tagName: "INPUT", type: "search" } });
  window.location.search = url.search;
  assert.equal(render().key, initial.key);
  timer();
  assert.equal(pushes[1], "/admin/products?page=1&in_stock=false");
  window.location.search = "?page=1&in_stock=false";
  render().props.onSubmit({ preventDefault() {} });
  assert.equal(pushes.length, 2);

  window.location.search = "?page=4";
  render();
  assert.notEqual(render().key, initial.key);
});

test("order search keeps edits across delayed navigation and restores history", () => {
  let search = "?status=new&page=3";
  let cursor, timer, destination;
  const slots = [];
  const effects = [];
  const window = {
    location: new URL("https://example.test/profile/orders" + search),
    history: {
      pushState(_, __, url) {
        window.location = new URL(url, window.location);
        destination = window.location.search;
      },
    },
    setTimeout: fn => timer = fn,
    clearTimeout: () => { timer = null; },
  };
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], value => { slots[index] = value; }];
    },
    useRef: initial => slots[cursor++] ??= { current: initial },
    useMemo: fn => fn(),
    useCallback: fn => slots[cursor++] ??= fn,
    useTransition: () => [false, fn => fn()],
    useEffect(fn, deps) {
      const index = cursor++;
      const prev = slots[index];
      if (!prev || deps.some((value, i) => value !== prev.deps[i])) {
        effects.push(() => {
          prev?.cleanup?.();
          slots[index] = { deps, cleanup: fn() };
        });
      }
    },
  };
  const { ProfileOrdersView } = load("widgets/profile-orders/ui/ProfileOrdersView.tsx", {
    "@/shared/lib/hooks/useLiveReload": { useLiveReload: () => {} },
    react, "next/navigation": { useSearchParams: () => new URLSearchParams(search) },
    "@/shared/lib/pagination": { toPageSize: () => 10 }, "@/shared/ui/pagination": {},
    "@/shared/ui": { getStoredAccessToken: () => null, getStoredRefreshToken: () => null },
    "@/shared/config": { ROUTES: {}, cn: () => "" }, "@/shared/api": {}, "@/shared/ui/select": {},
    "@/entities/auth": {}, "@/entities/order": {}, "@/entities/cart": {}, "@/entities/delivery": {},
    "@/shared/lib/format": {}, "next/link": {}, "lucide-react": {}, "./CancelOrderModal": {},
  }, {
    URL, URLSearchParams, window,
  });
  function render() {
    cursor = 0;
    const tree = ProfileOrdersView({ initialOrders: { items: [] } });
    effects.splice(0).forEach(fn => fn());
    const controls = {};
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!node?.props) return;
      if (node.props["aria-label"] === "Поиск по номеру заказа") controls.input = node.props;
      if (node.props.title === "Очистить поиск") controls.clear = node.props;
      visit(node.props.children);
    }
    visit(tree);
    return controls;
  }

  for (const clearByButton of [false, true]) {
    render().input.onChange({ target: { value: "123" } });
    const controls = render();
    timer();
    assert.equal(destination, "?status=new&q=123");
    if (clearByButton) controls.clear.onClick();
    else controls.input.onChange({ target: { value: "" } });
    assert.equal(render().input.value, "");
    search = destination;
    render();
    assert.equal(render().input.value, "");
    timer();
    assert.equal(destination, "?status=new");
    search = destination;
    render();
  }

  for (const value of ["123", "12", "1", ""]) {
    render().input.onChange({ target: { value } });
    render();
    timer();
    search = destination;
    render();
    assert.equal(render().input.value, value);
    assert.equal(window.location.searchParams.get("q"), value || null);
  }

  for (search of ["?status=new&q=1", "?status=new"]) {
    window.location.search = search;
    render();
    assert.equal(render().input.value, new URLSearchParams(search).get("q") ?? "");
    assert.equal(timer, null);
  }
});

function paginationFixture(props) {
  const react = require("react");
  const exports = load("shared/ui/pagination/Pagination.tsx", {
    "@/shared/lib/pagination": load("shared/lib/pagination.ts", {}),
    react, "lucide-react": { ChevronLeft: () => null, ChevronRight: () => null },
    "next/navigation": { useRouter: () => ({}) }, "@/shared/lib/useUnsavedChanges": {},
    "@/shared/config/cn": { cn: (...parts) => parts.filter(Boolean).join(" ") },
  });
  const render = Component => require("react-dom/server").renderToStaticMarkup(react.createElement(Component, props));
  return { ...exports, render };
}

test("page sizes default to 10 and remain selectable even with a single page", () => {
  const { PAGE_LIMITS, toPageSize } = load("shared/lib/pagination.ts", {});
  assert.deepEqual([...PAGE_LIMITS], [10, 50, 100]);
  assert.equal(toPageSize(), 10);
  assert.equal(toPageSize("24"), 10);
  assert.equal(toPageSize("50"), 50);
  assert.equal(toPageSize(["100"]), 100);
  const { Pagination, render } = paginationFixture({ page: 1, pages: 1, limit: 50 });
  const html = render(Pagination);
  assert.match(html, /Записей на странице/);
  assert.doesNotMatch(html, /Перейти/);
});

test("pagination keeps a bounded window, both ends and the selected page", () => {
  const { pageNumbers } = paginationFixture({});
  assert.deepEqual([...pageNumbers(1, 1134)], [1, 2, 3, 4, 5, "end", 1134]);
  assert.deepEqual([...pageNumbers(15, 1134)], [1, "start", 14, 15, 16, "end", 1134]);
  assert.deepEqual([...pageNumbers(1134, 1134)], [1, "start", 1130, 1131, 1132, 1133, 1134]);
  assert.deepEqual([...pageNumbers(2, 3)], [1, 2, 3]);
});

test("live product lists cancel work on server updates, ignore stale loads and preserve the last good data", async () => {
  const document = new EventTarget();
  const timers = new Set();
  const effects = [];
  const requests = [];
  let state = null;
  const { useLiveFallback } = load("shared/lib/hooks/useLiveReload.ts", {
    react: {
      useState: () => [state, value => { state = value; }],
      useEffect: fn => effects.push(fn),
      useRef: current => ({ current }),
    },
  }, {
    AbortController, document,
    window: {
      setTimeout: fn => { timers.add(fn); return fn; },
      clearTimeout: fn => timers.delete(fn),
    },
  });
  const update = (topic = "catalog") => document.dispatchEvent(
    Object.assign(new Event("grocery-live"), { detail: new Set([topic]) }),
  );
  const flush = () => {
    assert.equal(timers.size, 1);
    const [timer] = timers;
    timers.clear();
    return timer();
  };
  const render = initial => useLiveFallback("catalog coupons", initial, signal =>
    new Promise((resolve, reject) => requests.push({ signal, resolve, reject })));
  const original = [1];
  assert.equal(render(original), original);
  const cleanup = effects.splice(0).map(fn => fn()).filter(Boolean);
  update("orders");
  assert.equal(timers.size, 0);
  update();
  cleanup[0]();
  assert.equal(timers.size, 0);
  update();
  update("coupons");
  const slow = flush();
  update();
  assert.ok(requests[0].signal.aborted);
  const fast = flush();
  requests[1].resolve([2]);
  await fast;
  requests[0].resolve([3]);
  await slow;
  assert.deepEqual(render(original), [2]);
  update();
  const offline = flush();
  requests[2].reject(new Error("offline"));
  await offline;
  assert.deepEqual(render(original), [2]);
  assert.deepEqual(render([4]), [4]);
  update();
  cleanup.forEach(fn => fn());
  update();
  assert.equal(timers.size, 0);
});

test("catalog automatically appends unique products and stops at the last batch", async () => {
  const calls = [];
  const slots = [];
  const effects = [];
  let cursor, intersect;
  const noop = () => null;
  const { CatalogProductFeed } = load("widgets/catalog/ui/CatalogProductFeed.tsx", {
    "@/shared/lib/hooks/useLiveReload": { useLiveReload: () => {}, useLiveFallback: (_, initial) => initial },
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = initial;
        return [slots[index], value => {
          slots[index] = typeof value === "function" ? value(slots[index]) : value;
        }];
      },
      useRef: initial => slots[cursor++] ??= { current: initial },
      useLayoutEffect: noop,
      useMemo: fn => fn(),
      useCallback: fn => fn,
      useEffect: effect => effects.push(effect),
    },
    "lucide-react": { LoaderCircle: noop },
    "@/entities/product": { productApi: { getList: async params => {
      calls.push({ ...params });
      return { page: 2, pages: 2, items: [{ id: 2 }, { id: 3 }] };
    } } },
    "@/features/catalog-product-actions": { CatalogCartButton: noop, CatalogFavoriteButton: noop },
    "@/shared/config": { cn: (...parts) => parts.join(" ") },
    "@/shared/ui": { ProductCard: noop },
  }, {
    AbortController,
    IntersectionObserver: class {
      constructor(callback) { this.callback = callback; }
      observe(target) { intersect = () => this.callback([{ target, isIntersecting: true }]); }
      disconnect() {}
    },
  });
  const params = { store_id: 6, sort: "price_asc", category_id: 7, limit: 2, page: 1 };
  function render() {
    cursor = 0;
    const [grid, sentinel] = CatalogProductFeed({
      initialProducts: { items: [{ id: 1 }, { id: 2 }], page: 1, pages: 2 }, params,
      viewMode: "grid", cartProductIds: [], favoriteProductIds: [],
    }).props.children;
    if (sentinel) sentinel.props.ref.current = { isConnected: true };
    effects.splice(0).forEach(effect => effect());
    return { grid, sentinel };
  }
  assert.equal(render().sentinel.props.role, "status");
  intersect();
  intersect();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [{ ...params, page: 2 }]);
  const { grid, sentinel } = render();
  assert.deepEqual(Array.from(grid.props.children, node => node.props.product.id), [1, 2, 3]);
  assert.equal(sentinel, null);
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
    "@/shared/lib/decimal-input": load("shared/lib/decimal-input.ts", {}),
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
    assert.equal(field.error, "");
  }
  for (const [name, raw] of [
    ["price", "10.199"], ["price", "-55"], ["old_price", "3.1.2"],
    ["quantity_step", "1.2345"], ["low_stock_threshold", "-0.1"], ["min_quantity", "0"],
  ]) {
    field.value = raw;
    numberProps(name).onInput({ currentTarget: field });
    assert.equal(field.value, raw);
    assert.ok(field.error, name + " " + raw);
  }
});

test("decimal controls normalize commas without moving the cursor or losing significant digits", () => {
  const { decimalInputProps } = load("shared/lib/decimal-input.ts", {});
  const field = {
    min: "0.01", max: "100", selectionStart: 2,
    setSelectionRange(start, end) { this.cursor = [start, end]; },
    setCustomValidity(message) { this.error = message; },
  };
  const enter = value => {
    field.value = value;
    decimalInputProps().onInput({ currentTarget: field });
    return field.error;
  };
  assert.equal(enter("2,49"), "");
  assert.deepEqual(field.cursor, [2, 2]);
  assert.equal(field.value, "2.49");
  assert.match(enter("0"), /0,01/);
  assert.match(enter("100,01"), /100/);
  assert.match(enter("0,123"), /до 2/);
  assert.equal(field.value, "0.123");
  assert.ok(enter("1,2,3"));
  assert.ok(enter("1e2"));
  assert.equal(enter("100,00"), "");
  assert.equal(enter(""), "");
});


test("client list restores page, limit and filters from the URL after reload", () => {
  const window = {
    location: new URL("https://example.test/admin/feedback?status=new&limit=50#list"),
    history: { replaceState: (_, __, url) => { window.location = url; } },
  };
  const { useListPagination } = load("shared/ui/pagination/Pagination.tsx", {
    "@/shared/lib/pagination": load("shared/lib/pagination.ts", {}),
    react: { useCallback: fn => fn }, "lucide-react": {},
    "next/navigation": { useSearchParams: () => window.location.searchParams },
    "@/shared/lib/useUnsavedChanges": {}, "@/shared/config/cn": {},
  }, { window, URL });
  useListPagination().setPage(6);
  assert.equal(useListPagination().page, 6);
  assert.equal(useListPagination().limit, 50);
  useListPagination().changeLimit(100);
  assert.equal(useListPagination().page, 1);
  assert.equal(useListPagination().limit, 100);
  assert.equal(window.location.searchParams.get("status"), "new");
  assert.equal(window.location.hash, "#list");
  useListPagination().setPage(1, { status: "" });
  assert.equal(window.location.searchParams.has("status"), false);
});

test("catalog category links reset pagination and allow scrolling to the top", () => {
  const links = [];
  const noop = () => null;
  const catalogUrl = load("widgets/catalog/lib/catalogUrl.ts", {
    "@/shared/config": { ROUTES: { CATALOG: "/catalog" } },
  }, { URLSearchParams });
  const { CatalogSidebar } = load("components/catalog/CatalogSidebar.tsx", {
    react: require("react"),
    "next/link": { default: ({ href, scroll }) => { links.push({ href, scroll }); return null; } },
    "lucide-react": require("lucide-react"),
    "@/entities/category": { CategoryThumbnail: noop },
    "@/widgets/catalog/lib/catalogUrl": catalogUrl,
    "@/widgets/catalog/ui/DietaryFilter": { DietaryFilter: noop },
    "@/widgets/catalog/ui/ProductTypeFilter": { ProductTypeFilter: noop },
    "@/widgets/catalog/ui/CatalogPriceFilter": { CatalogPriceFilter: noop },
  });
  require("react-dom/server").renderToStaticMarkup(require("react").createElement(CatalogSidebar, {
    categories: [{ id: 1, name: "Овощи и фрукты" }],
    currentParams: { category_id: "3", page: "4", sort: "price_asc" },
    currentCategoryId: 3, hasDiscount: false, hasDiscountAvailable: false,
    hasHalalAvailable: false, sliderMax: 1490,
  }));
  assert.deepEqual(links.map(link => link.href), [
    "/catalog?sort=price_asc", "/catalog?category_id=1&sort=price_asc",
  ]);
  for (const link of links) assert.notEqual(link.scroll, false);
});
