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
  const stats = { options, fcm: true, web: false, devices: 3, browsers: 0, audience: 2 };
  const state = [stats, options];
  let slot;
  const noop = () => null;
  let nextId = 0;
  const imports = {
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
    "@/entities/admin-upload": {},
    "@/shared/ui/action-dialog": { confirmAction: async () => confirm },
    "@/entities/admin-notification": { adminNotificationApi: {
      getPush: async () => stats,
      savePush: async data => { calls.push(["save", data]); return data; },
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
    const campaign = find(root, node => node.props.stats === stats);
    return {options: find(root, node => node.type === "form"), form: campaign.type(campaign.props)};
  };
  const fill = () => {
    const {form} = render();
    find(form, node => node.props.maxLength === 65).props.onChange({target:{value:"Яблоки"}});
    find(form, node => node.type === "textarea").props.onChange({target:{value:"Новая цена"}});
  };
  const send = value => render().form.props.onSubmit({preventDefault:noop,nativeEvent:{
    submitter: value && {getAttribute: () => value},
  }});
  return {render, send, fill, calls};
}

test("admin push Enter tests only the sender, cancelled broadcast queues nothing", async () => {
  const fixture = panel(false);
  fixture.fill();
  await fixture.send();
  await fixture.send("campaign");
  assert.deepEqual(fixture.calls.map(call => call[0]), ["test"]);
});

test("admin push retries reuse the request ID and success clears the message", async () => {
  const fixture = panel(true,true);
  fixture.fill();
  await fixture.send("campaign");
  await fixture.send("campaign");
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
});
