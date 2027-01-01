const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function find(node, predicate) {
  if (!node || typeof node !== "object") return;
  if (node.type && predicate(node)) return node;
  for (const child of [node.props?.children].flat(2)) {
    const found = find(child, predicate);
    if (found) return found;
  }
}

function panel(confirm, failOnce = false) {
  const calls = [];
  const options = { cart_minutes: 120, prices: true, stock: true, loyalty: true, support: true, coupons: true };
  const stats = { options, fcm: true, web: false, devices: 3, browsers: 0, audience: 2, customers: 1 };
  const state = [stats];
  let slot;
  const noop = () => null;
  let nextId = 0;
  const imports = {
    "@/shared/lib/useUnsavedChanges": { useUnsavedChanges: noop },
    "@/shared/lib/hooks/useLiveReload": { useLiveReload: () => {} },
    react: {
      useState: initial => {
        const index = slot++;
        if (!(index in state)) state[index] = initial;
        return [state[index], value => state[index] = typeof value === "function" ? value(state[index]) : value];
      },
      useRef: initial => state[slot++] ??= { current: initial },
      useCallback: f => f, useEffect: noop,
    },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "lucide-react": new Proxy({}, { get: () => noop }),
    "next/image": noop,
    "@/shared/ui/thumbnail/Thumbnail": { Thumbnail: noop },
    "@/shared/api": { getAdminErrorMessage: () => "Ошибка" },
    "@/entities/admin-product": {},
    "@/entities/admin-upload": { MediaPicker: noop },
    "@/shared/ui/ReadySubmit": { ReadySubmit: "button" },
    "@/shared/ui/action-dialog": { confirmAction: async () => confirm },
    "@/entities/admin-notification": { adminNotificationApi: {
      getPush: async () => stats,
      savePush: async (data, expected) => { calls.push(["save", data, expected]); return data; },
      sendPush: async (data, mode) => {
        calls.push([mode, data]);
        if (failOnce) { failOnce = false; throw new Error("offline"); }
        return {queued: 2};
      },
    }},
  };
  const module = {exports: {}};
  const source = fs.readFileSync(path.join(__dirname, "../src/widgets/admin-notification-settings/ui/PushPanel.tsx"), "utf8");
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true,
  }}).outputText, { module, exports: module.exports, require: name => imports[name],
    crypto: {randomUUID: () => String(++nextId)} });
  const render = () => {
    slot = 0;
    const root = module.exports.PushPanel();
    const campaign = find(root, node => node.type?.name === "Campaign");
    return {options: find(root, node => node.type === "form"), form: campaign.type(campaign.props)};
  };
  const fill = (title = "Яблоки", body = "Новая цена") => {
    const {form} = render();
    find(form, node => node.props["aria-describedby"] === "push-title-length").props.onChange({target:{value:title}});
    find(form, node => node.type === "textarea").props.onChange({target:{value:body}});
  };
  let resets = 0;
  const send = value => render().form.props.onSubmit({
    preventDefault: noop,
    currentTarget: { reset: () => { resets += 1; } },
    nativeEvent: {
      submitter: value && {getAttribute: () => value},
    },
  });
  return {render, send, fill, calls, get resets() { return resets; }};
}

test("admin push Enter tests only the sender, cancelled broadcast queues nothing", async () => {
  const fixture = panel(false);
  fixture.fill();
  await fixture.send();
  await fixture.send("campaign");
  assert.deepEqual(fixture.calls.map(call => call[0]), ["test"]);
  assert.equal(fixture.resets, 0);
});

test("admin push retries reuse the request ID and success clears the message", async () => {
  const fixture = panel(true,true);
  fixture.fill();
  await fixture.send("campaign");
  assert.equal(fixture.resets, 0);
  await fixture.send("campaign");
  assert.equal(fixture.resets, 1);
  assert.equal(fixture.calls[0][1].request_id,fixture.calls[1][1].request_id);
  assert.equal(fixture.calls[1][1].title,"Яблоки");
  assert.equal(find(fixture.render().form, n => n.type==="textarea").props.value,"");
});

test("cart reminders can be disabled without losing other settings", async () => {
  const {render,calls}=panel(false);
  find(render().options,n=>n.props.type==="number").props.onChange({target:{valueAsNumber:0}});
  await render().options.props.onSubmit({preventDefault() {}});
  assert.equal(calls[0][1].cart_minutes,0);
  assert.equal(calls[0][1].prices,true);
  assert.equal(calls[0][2].cart_minutes,120);
  assert.equal(calls[0][2].prices,true);
});

test("campaign starts blank and sends only the operator's current text and destination", async () => {
  const { render, fill, send, calls } = panel(true);
  const title = () => find(render().form, node => node.props["aria-describedby"] === "push-title-length").props.value;
  const body = () => find(render().form, node => node.type === "textarea").props.value;
  const destination = () => find(render().form, node => node.type === "select").props;
  assert.equal(title(), "");
  assert.equal(body(), "");
  assert.equal(destination().value, "message");
  await send("campaign");
  fill("   ", "Текст");
  await send("campaign");
  assert.equal(calls.length, 0);
  fill("🎈".repeat(66), "Текст");
  await send("campaign");
  fill("Праздник", "🎈".repeat(181));
  await send("campaign");
  assert.equal(calls.length, 0);
  fill("  Выставка открыта! ", "Заходите с 12:00.\nЖдём вас в субботу! 🎉");
  await send("campaign");
  assert.equal(calls[0][1].title, "Выставка открыта!");
  assert.equal(calls[0][1].body, "Заходите с 12:00.\nЖдём вас в субботу! 🎉");
  assert.equal(calls[0][1].destination, "message");
  assert.equal(title(), "");
  assert.equal(body(), "");
  fill("Вечерние цены", "Скидки до закрытия магазина.");
  destination().onChange({target: {value: "product"}});
  await send("campaign");
  assert.equal(calls.length, 1, "selecting a product is required");
  destination().onChange({target: {value: "discounts"}});
  await send("campaign");
  assert.equal(calls[1][1].destination, "discounts");
  assert.equal(calls[1][1].product_id, null);
  assert.notEqual(calls[0][1].request_id, calls[1][1].request_id);
  assert.equal(destination().value, "message");
});
