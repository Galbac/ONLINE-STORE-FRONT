const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const { renderToStaticMarkup } = require("react-dom/server");

function renderReviews(items, loading) {
  const source = readFileSync(path.join(__dirname, "../src/app/(admin-panel)/admin/reviews/AdminReviewsView.tsx"), "utf8");
  const exports = {};
  const imports = {
    "@/shared/lib/hooks/useLiveReload": { useLiveReload: () => {} },
    react: {
      useState: value => [typeof value === "boolean" ? loading : value, () => {}],
      useCallback: fn => fn,
      useTransition: () => [false],
    },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "lucide-react": new Proxy({}, { get: () => () => null }),
    "@/shared/ui/thumbnail/Thumbnail": { Thumbnail: () => null },
    "@/shared/ui": { Button: ({ children }) => children },
    "@/shared/ui/pagination": {
      Pagination: () => null,
      useListPagination: () => ({ page: 1, limit: 10, searchParams: new URLSearchParams() }),
      useListRequest: () => {},
    },
  };
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, require: name => imports[name] || {} });
  return renderToStaticMarkup(exports.default({ initialData: { items, pages: 1 } }));
}

test("review filters keep both populated and empty results visible during refresh", () => {
  const review = { id: 1, product_id: 5, product_name: "Йогурт", product_article: "Y-05", user_name: "Анна", text: "Отличный товар", rating: 5, created_date: "2026-01-02" };
  for (const loading of [false, true]) {
    const html = renderReviews([review], loading);
    assert.match(html, /Йогурт/);
    assert.match(html, /Y-05/);
    assert.match(html, /Отличный товар/);
    assert.match(renderReviews([], loading), /Отзывы не найдены/);
  }
});
