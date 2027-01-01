const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../src/features/create-admin-product/ui/AdminProductCreateForm.tsx"), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function find(node, test) {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = find(child, test);
      if (hit) return hit;
    }
  } else if (node.props) {
    return test(node.props) ? node.props : find(node.props.children, test);
  }
}

for (const failedIndex of [0, 1]) {
  test("retry after failure of product image " + (failedIndex + 1) + " preserves the product and previous images", async () => {
    let cursor = 0, creates = 0, fail = true, pending;
    const state = [], images = [], redirects = [];
    const modules = {
      "@/shared/ui/AdminSection": {},
      "@/shared/ui/ReadySubmit": { ReadySubmit: "button" },
      "@/shared/lib/useFormChanges": { useFormChanges: () => ({bindings: {}, changed: true, submit: handler => handler}), saveInTransition: (start, save) => start(save) },
    "@/shared/ui/catalog-fields": {},
    "@/shared/ui/food-fields": { FoodFields: () => null },
    "@/shared/lib/food-info": require("./helpers/food-info.cjs"),
      react: {
        useState(initial) {
          const i = cursor++;
          if (!(i in state)) state[i] = initial;
          return [state[i], next => { state[i] = typeof next === "function" ? next(state[i]) : next; }];
        },
        useTransition: () => [false, action => { pending = action(); }],
      },
      "react/jsx-runtime": require("react/jsx-runtime"),
      "next/link": { default: "a" },
      "lucide-react": { ImagePlus: "svg", Save: "svg", X: "svg" },
      "@/entities/admin-product": { adminProductApi: {
        create: async () => ({ id: 70 + ++creates }),
        addImage: async (id, data) => {
          if (fail && data.sort_order === failedIndex) throw new Error("Upload failed");
          images.push([id, data.file.name, data.is_main, data.sort_order]);
        },
      } },
      "@/shared/api": { getStoredAdminAccessToken: () => "test", getAdminErrorMessage: error => error.message },
      "@/shared/config": { cn: () => "", ROUTES: { ADMIN_PRODUCT_EDIT: id => "/admin/products/" + id } },
    };
    const api = {};
    vm.runInNewContext(compiled, {
      exports: api, require: name => { assert.ok(name in modules, name); return modules[name]; },
      window: { location: { replace: url => redirects.push(url) } },
      FormData: class {
        get(key) {
          return ({ name: "Хлеб", slug: "hleb", category_id: "1", price: "52", unit: "шт" })[key] ?? "";
        }
      },
    });
    const render = () => { cursor = 0; return api.AdminProductCreateForm({ categories: [] }); };
    const submit = async () => {
      render().props.onSubmit({ preventDefault() {}, currentTarget: {} });
      await pending;
    };
    find(render(), props => props.type === "file").onChange({ target: { files: [{ name: "a.jpg" }, { name: "b.jpg" }] } });
    await submit();
    assert.equal(creates, 1);
    assert.equal(redirects.length, 0);
    assert.match(find(render(), props => props.role === "alert").children, /Товар создан/);
    fail = false;
    await submit();
    assert.equal(creates, 1);
    assert.deepEqual(images, [[71, "a.jpg", true, 0], [71, "b.jpg", false, 1]]);
    assert.deepEqual(redirects, ["/admin/products/71"]);
  });
}
