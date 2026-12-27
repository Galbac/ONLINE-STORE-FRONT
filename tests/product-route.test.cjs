const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function route(getBySlug, storeId = "5") {
  const notFound = new Error("not found");
  const imports = {
    "react/jsx-runtime": require("react/jsx-runtime"),
    react: { cache: fn => fn },
    "next/headers": { cookies: async () => ({ get: key => key === "current_store_id" && { value: storeId } }) },
    "next/navigation": { notFound: () => { throw notFound; } },
    "@/shared/api": { isApiErrorStatus: (error, status) => error.status === status },
    "@/entities/product": { productApi: { getBySlug } },
    "@/widgets/product": { ProductPage: () => null },
  };
  const source = fs.readFileSync(path.join(__dirname, "../src/app/product/[slug]/page.tsx"), "utf8");
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, require: key => imports[key] });
  const props = { params: Promise.resolve({ slug: "milk" }) };
  return { page: () => exports.default(props), metadata: () => exports.generateMetadata(props), notFound };
}

test("missing product uses the not-found route for both page and metadata", async () => {
  const view = route(async () => { throw Object.assign(new Error("missing"), { status: 404 }); });
  await assert.rejects(view.page, error => error === view.notFound);
  await assert.rejects(view.metadata, error => error === view.notFound);
});

test("product service outage remains retryable", async () => {
  const unavailable = Object.assign(new Error("unavailable"), { status: 503 });
  const view = route(async () => { throw unavailable; });
  await assert.rejects(view.page, error => error === unavailable);
});

test("product content and title use the selected store and requested slug", async () => {
  const product = { name: "Молоко", seo: { meta_title: "Молоко 1 л" } };
  const view = route(async (slug, options) => {
    assert.equal(slug, "milk");
    assert.equal(options.store_id, 5);
    return product;
  });
  const page = await view.page();
  assert.equal(page.props.product, product);
  assert.equal(page.props.selectedStoreId, 5);
  assert.equal((await view.metadata()).title.absolute, product.seo.meta_title);
});

test("invalid store cookies do not send a store filter", async () => {
  const view = route(async (_slug, options) => {
    assert.equal("store_id" in options, false);
    return { name: "Молоко" };
  }, "-2");
  assert.equal((await view.page()).props.selectedStoreId, undefined);
});
