const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function fixture(confirmed, search = "", imageUrl = "") {
  const banner = { id: 45, title: "Баннер", bg_color: "#059669", sort_order: 0, is_active: true };
  const state = [{ items: [banner], total: 1, page: 1, limit: 10, pages: 1 }, false, new URLSearchParams(search).get("q") ?? "", true, null, [{ id: 7, name: "Садовая", address: "Садовая, 7" }], false, 0, banner.title, "", "", "", "", "/catalog", banner.bg_color, 0, imageUrl, true, 45, null];
  const calls = [];
  const patches = [];
  const tasks = [];
  let cursor = 0;
  const noop = () => null;
  const imports = {
    "@/shared/lib/hooks/useLiveReload": { useLiveReload: () => {} },
    "@/shared/lib/useFormChanges": { useFormChanges: () => ({bindings: { onChange: noop }, changed: true, submit: handler => handler}), saveInTransition: (start, save) => start(save) },
    "@/shared/lib/useUnsavedChanges": { guardNavigation: proceed => proceed() },
    "@/shared/ui/action-dialog": { confirmAction: async () => confirmed },
    react: { useState: initial => { const slot = cursor++; if (!(slot in state)) state[slot] = initial; return [state[slot], value => { state[slot] = value; }]; }, useTransition: () => [false, callback => tasks.push(callback())], useCallback: callback => callback, useEffect: noop },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "lucide-react": new Proxy({}, { get: () => noop }),
    "@/entities/delivery": { deliveryApi: { getAllPickupPoints: noop } },
    "@/entities/banner": { BannerImage: noop, BannerCover: noop },
    "@/shared/ui/catalog-fields": { FilePreview: noop },
    "@/entities/admin-upload": { MediaPicker: noop, adminUploadApi: { uploadImage: async data => {
      calls.push(["upload", data.entity_type, data.file.name]);
      return { url: "/media/banner/upload.webp" };
    }, uploadStoryVideo: async file => {
      calls.push(["video", file.name]);
      return { url: "/media/banner/clip.mp4" };
    } } },
    "@/shared/ui": { Button: noop },
    "@/shared/ui/AdminSection": { AdminSection: noop },
    "@/shared/ui/pagination": { Pagination: noop, useListRequest: noop, useListPagination: () => ({ page: 1, limit: 10, searchParams: new URLSearchParams(search), setPage: (page, filters) => calls.push([page, { ...filters }]), changeLimit: noop }) },
    "@/shared/api": { AdminApiError: Error, getStoredAdminAccessToken: () => "test-token", getAdminErrorMessage: () => "error", adminApiClient: { patch: async (url, data) => { patches.push(data); calls.push([url, data.bg_color, data.image_url]); }, delete: async url => calls.push(url), get: async () => ({ items: [], pages: 0 }) } },
  };
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, "../src/app/(admin-panel)/admin/banners/AdminBannersView.tsx"), "utf8");
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, {
    module, exports: module.exports, URL,
    require: name => { assert.ok(name in imports, name); return imports[name]; },
    window: { confirm: () => confirmed },
  });
  const render = () => { cursor = 0; return module.exports.default({ initialData: null }); };
  function nodes(value) {
    if (Array.isArray(value)) return value.flatMap(nodes);
    if (!value?.props) return [];
    return [value, ...nodes(value.props.children)];
  }
  return { calls, patches, render, nodes,
    save: async () => {
      await nodes(render()).find(e => e.type === "form").props.onSubmit({ preventDefault() {} });
      await Promise.all(tasks);
    },
    remove: async () => { await nodes(render()).find(e => e.props["aria-label"] === "Удалить Баннер").props.onClick(); await Promise.all(tasks); } };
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

test("banner validation does not offer to reload the list and clears on correction", async () => {
  const f = fixture(true);
  const nodes = () => f.nodes(f.render());
  const field = name => nodes().find(n => n.props.name === name);
  const alert = () => nodes().find(n => n.props.role === "alert");
  for (const name of ["web_enabled", "hero_enabled", "stories_enabled"]) {
    field(name).props.onChange({ target: { checked: false } });
  }
  await f.save();
  assert.ok(alert());
  assert.ok(!nodes().some(n => n.props.children === "Повторить загрузку"));
  field("stories_enabled").props.onChange({ target: { checked: true } });
  assert.equal(alert(), undefined);
  field("starts_at").props.onChange({ target: { value: "2026-12-28T11:00" } });
  field("ends_at").props.onChange({ target: { value: "2026-12-28T10:00" } });
  await f.save();
  assert.ok(alert());
  assert.deepEqual(f.calls, []);
  field("ends_at").props.onChange({ target: { value: "2026-12-28T12:00" } });
  assert.equal(alert(), undefined);
  await f.save();
  assert.equal(f.patches.length, 1);
});

test("banner palette saves the selected color without requiring an image", async () => {
  const f = fixture(true);
  const picker = f.nodes(f.render()).find(node => node.props.id === "banner-bg-color");
  assert.equal(picker.props.type, "color");
  picker.props.onChange({ target: { value: "#aa5522" } });
  await f.save();
  assert.deepEqual(f.calls, [["/api/admin/banners/45", "#aa5522", null]]);
});

test("banner image uploads on save with banner purpose and uses the returned URL", async () => {
  const f = fixture(true);
  const input = f.nodes(f.render()).find(node => node.props.type === "file");
  input.props.onChange({ target: { files: [{ name: "delivery.png" }] } });
  assert.equal(f.calls.length, 0);
  await f.save();
  assert.deepEqual(f.calls, [
    ["upload", "banner", "delivery.png"],
    ["/api/admin/banners/45", "#059669", "/media/banner/upload.webp"],
  ]);
});

test("banner filters restore from URL, reset page and preserve scroll on pagination", () => {
  const f = fixture(true, "is_active=false&has_image=true&q=apple");
  const elements = f.nodes(f.render());
  const status = elements.find(e => e.type === "select" && e.props.name === "is_active");
  assert.equal(status.props.value, "false");
  assert.equal(elements.find(e => e.props.name === "has_image").props.value, "true");
  assert.equal(elements.find(e => e.props.type === "search").props.value, "apple");
  assert.equal(elements.find(e => e.props.label === "Страницы баннеров").props.keepPosition, true);
  status.props.onChange({target: {value: "true"}});
  assert.deepEqual(f.calls, [[1, { is_active: "true" }]]);
});

for (const replacing of [false, true]) {
  test(`remove banner image on save without deleting the stored file (replacement: ${replacing})`, async () => {
    const f = fixture(true, "", "/media/banner/old.webp");
    if (replacing) {
      f.nodes(f.render()).find(node => node.props.type === "file")
        .props.onChange({ target: { files: [{ name: "replacement.png" }] } });
    }
    const remove = () => f.nodes(f.render()).find(node =>
      node.type === "button" && node.props.children?.includes?.("Удалить изображение"));
    remove().props.onClick();
    assert.equal(remove(), undefined);
    assert.equal(f.nodes(f.render()).find(node => node.props.name === "image_url").props.value, "");
    assert.deepEqual(f.calls, []);
    await f.save();
    assert.deepEqual(f.calls, [["/api/admin/banners/45", "#059669", null]]);
  });
}

test("mobile banner artwork and button label are trimmed and saved independently", async () => {
  const f = fixture(true, "", "/media/main.png");
  for (const [id, value] of [["banner-mobile", " /media/mobile.png "], ["banner-button", " К товарам "]]) {
    f.nodes(f.render()).find(n => n.props.id === id).props.onChange({ target: { value } });
  }
  await f.save();
  assert.equal(f.patches[0].image_url, "/media/main.png");
  assert.equal(f.patches[0].mobile_image_url, "/media/mobile.png");
  assert.equal(f.patches[0].button_text, "К товарам");
});

test("story-only publication saves Moscow time even on a workstation in another zone", async () => {
  const f = fixture(true);
  const change = (name, value) => f.nodes(f.render()).find(n => n.props.name === name)
    .props.onChange({ target: { checked: value, value } });
  change("web_enabled", false);
  change("hero_enabled", false);
  change("stories_enabled", false);
  await f.save();
  assert.equal(f.calls.length, 0);
  change("stories_enabled", true);
  change("starts_at", "2026-12-25T01:00");
  change("ends_at", "2026-12-25T01:00:00");
  await f.save();
  assert.equal(f.calls.length, 0);
  change("ends_at", "2026-12-25T16:30");
  await f.save();
  assert.equal(f.patches[0].starts_at, "2026-12-24T22:00:00.000Z");
  assert.equal(f.patches[0].ends_at, "2026-12-25T13:30:00.000Z");
  assert.equal(f.patches[0].hero_enabled, false);
  assert.equal(f.patches[0].web_enabled, false);
  assert.equal(f.patches[0].stories_enabled, true);
});

test("uploading a mobile cover preserves the main banner and waits for save", async () => {
  const f = fixture(true, "", "/media/main.png");
  const input = f.nodes(f.render()).find(n => n.props.type === "file" && n.props["aria-label"] === "Обложка в приложении");
  input.props.onChange({ target: { files: [{name: "phone.png"}] } });
  assert.equal(f.calls.length, 0);
  await f.save();
  assert.deepEqual(f.calls, [
    ["upload", "banner", "phone.png"],
    ["/api/admin/banners/45", "#059669", "/media/main.png"],
  ]);
  assert.equal(f.patches[0].mobile_image_url, "/media/banner/upload.webp");
});

test("cancel mobile replacement or restore fallback without deleting any media", async () => {
  const f = fixture(true, "", "/media/main.png");
  const fields = () => f.nodes(f.render());
  fields().find(n => n.props.id === "banner-mobile").props.onChange({ target: { value: "/media/previous.webp" } });
  fields().find(n => n.props.type === "file" && n.props["aria-label"] === "Обложка в приложении")
    .props.onChange({ target: { files: [{name: "phone.png"}] } });
  fields().find(n => n.props.children === "Отменить выбор файла").props.onClick();
  assert.equal(fields().find(n => n.props.id === "banner-mobile").props.value, "/media/previous.webp");
  fields().find(n => n.type === "button" && n.props.children?.includes?.("Убрать обложку")).props.onClick();
  await f.save();
  assert.deepEqual(f.calls, [["/api/admin/banners/45", "#059669", "/media/main.png"]]);
  assert.equal(f.patches[0].mobile_image_url, null);
});

test("feed campaigns need explicit opt-in and can run without any other placement", async () => {
  const f = fixture(true);
  const channel = name => f.nodes(f.render()).find(n => n.props.name === name);
  assert.equal(channel("feed_enabled").props.checked, false);
  for (const name of ["web_enabled", "hero_enabled", "stories_enabled"]) {
    channel(name).props.onChange({ target: { checked: false } });
  }
  channel("feed_enabled").props.onChange({ target: { checked: true } });
  await f.save();
  assert.equal(f.patches[0].feed_enabled, true);
  assert.equal(f.patches[0].stories_enabled, false);
  assert.equal(f.patches[0].hero_enabled, false);
  assert.equal(f.patches[0].web_enabled, false);
});

test("story file waits for save and keeps the existing poster", async () => {
  const f = fixture(true, "", "/media/main.webp");
  const picker = () => f.nodes(f.render()).find(n => n.props.accept === "video/mp4,.mp4");
  picker().props.onChange({ target: { files: [{ name: "clip.mp4", type: "video/mp4", size: 1024 }] } });
  assert.deepEqual(f.calls, []);
  await f.save();
  assert.deepEqual(f.calls[0], ["video", "clip.mp4"]);
  assert.equal(f.patches[0].story_video_url, "/media/banner/clip.mp4");
  assert.equal(f.patches[0].image_url, "/media/main.webp");
});

test("story URLs must point to MP4 and can be cleared without deleting the file", async () => {
  const f = fixture(true);
  const set = value => f.nodes(f.render()).find(n => n.props.name === "story_video_url").props.onChange({ target: { value } });
  set("http://example.org/clip.mp4");
  await f.save();
  assert.deepEqual(f.calls, []);
  set("https://example.org/clip.mp4?v=3");
  assert.equal(f.nodes(f.render()).find(n => n.type === "video").props.src, "https://example.org/clip.mp4?v=3");
  f.nodes(f.render()).find(n => n.props.children === "Убрать видео из истории").props.onClick();
  await f.save();
  assert.equal(f.patches[0].story_video_url, null);
});

test("series files upload only on save, in the chosen order, with disclosure", async () => {
  const f = fixture(true);
  const fields = () => f.nodes(f.render());
  const input = name => fields().find(n => n.props.name === name);
  for (const [name, value] of [["advertiser", "Сеть магазинов"], ["erid", "test001"]]) {
    input(name).props.onChange({ target: { value } });
  }
  input("frame-files").props.onChange({ target: { files: [
    { name: "one.png", type: "image/png", size: 1200 },
    { name: "two.mp4", type: "video/mp4", size: 3000 },
  ] } });
  fields().find(n => n.props["aria-label"] === "Поднять кадр 2").props.onClick();
  assert.deepEqual(f.calls, []);
  await f.save();
  assert.equal(f.patches[0].advertiser, "Сеть магазинов");
  assert.equal(f.patches[0].erid, "test001");
  assert.equal(f.patches[0].story_frames[0].video_url, "/media/banner/clip.mp4");
  assert.equal(f.patches[0].story_frames[1].image_url, "/media/banner/upload.webp");
});

test("empty frame prevents publishing and removing it clears the series", async () => {
  const f = fixture(true);
  f.nodes(f.render()).find(n => n.props.children === "Добавить по ссылке").props.onClick();
  await f.save();
  assert.deepEqual(f.calls, []);
  f.nodes(f.render()).find(n => n.props["aria-label"] === "Убрать кадр 1").props.onClick();
  await f.save();
  assert.equal(f.patches[0].story_frames.length, 0);
});

test("banner push requires both fields and saves the link and trimmed copy", async () => {
  const f = fixture(true);
  const enter = (name, value) => f.nodes(f.render()).find(n => n.props.name === name).props.onChange({ target: { value } });
  enter("push_title", "  Скидки  ");
  await f.save();
  assert.equal(f.patches.length, 0);
  enter("push_body", "  Только сегодня  ");
  await f.save();
  assert.equal(f.patches[0].push_title, "Скидки");
  assert.equal(f.patches[0].push_body, "Только сегодня");
  assert.equal(f.patches[0].link, "/catalog");
});

test("declining publication with a push keeps the draft and skips uploads and save", async () => {
  const f = fixture(false);
  for (const [name, value] of [["push_title", "Подарки"], ["push_body", "Всё для праздника"]]) {
    f.nodes(f.render()).find(n => n.props.name === name).props.onChange({ target: { value } });
  }
  await f.save();
  assert.deepEqual(f.calls, []);
  assert.equal(f.nodes(f.render()).find(n => n.props.name === "push_body").props.value, "Всё для праздника");
});

test("banner targets one store or explicitly clears its scope", async () => {
  for (const [value, expected] of [["7", 7], ["", null]]) {
    const f = fixture(true);
    const field = () => f.nodes(f.render()).find(n => n.props.name === "store_id");
    assert.equal(field().props.value, "");
    field().props.onChange({ target: { value: "7" } });
    assert.equal(field().props.value, 7);
    field().props.onChange({ target: { value } });
    await f.save();
    assert.equal(f.patches[0].store_id, expected);
  }
});
