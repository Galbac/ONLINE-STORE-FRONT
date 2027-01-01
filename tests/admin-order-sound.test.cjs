const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const load = (file, globals = {}, imports = {}) => {
  const module = { exports: {} };
  const source = ts.transpileModule(readFileSync(path.join(__dirname, "..", file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(source, {
    module,
    exports: module.exports,
    Event,
    AbortController,
    AbortSignal,
    setTimeout,
    clearTimeout,
    require: (name) => {
      assert.ok(name in imports, `Unexpected import: ${name}`);
      return imports[name];
    },
    ...globals,
  });
  return module.exports;
};
test("notification settings validate the sender and Telegram fields before submission", () => {
  const react = require("react");
  const { AdminNotificationSettingsView } = load("src/widgets/admin-notification-settings/ui/AdminNotificationSettingsView.tsx", {}, {
    react, "react/jsx-runtime": require("react/jsx-runtime"), "lucide-react": require("lucide-react"),
    "@/shared/lib/hooks/useLiveReload": { useLiveReload() {} },
    "@/shared/ui/action-dialog": {},
    "./PushPanel": { PushPanel: () => null },
    "@/shared/ui/ReadySubmit": { ReadySubmit: "button" },
    "@/shared/lib/useFormChanges": { useFormChanges: () => ({ bindings: {}, submit: fn => fn }) },
    "@/entities/admin-notification": {}, "@/shared/api": {}, "@/shared/lib/admin-order-sound": {},
  });
  const html = require("react-dom/server").renderToStaticMarkup(
    react.createElement(AdminNotificationSettingsView, { settings: { admin_order_sound_volume: 0.5 } }),
  );
  const inputs = html.match(/<input\b[^>]*>/g);
  const sender = inputs.find(tag => tag.includes('name="email_sender_name"'));
  assert.match(sender, /required/);
  assert.match(sender, /maxlength="255"/i);
  const pattern = new RegExp(sender.match(/pattern="([^"]+)"/)[1]);
  assert.equal(pattern.test("   "), false);
  assert.equal(pattern.test(" Магазин "), true);
  assert.match(inputs.find(tag => tag.includes('name="telegram_admin_chat_id"')), /maxlength="100"/i);
});

const flush = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const audioFixture = ({ blocked = false, failFirstFetch = false, storageBlocked = false } = {}) => {
  let context;
  let fetches = 0;
  let resumes = 0;
  let decode = async () => ({ duration: 2.1 });
  const storage = new Map();
  const nodes = [];
  const gains = [];
  class AudioContext {
    constructor() {
      context = this;
      this.state = "suspended";
      this.currentTime = 0;
    }
    async resume() {
      resumes++;
      if (blocked) throw new Error("Blocked");
      this.state = "running";
    }
    decodeAudioData(bytes) {
      return decode(bytes);
    }
    createBufferSource() {
      const node = {
        connect() {},
        disconnect() {},
        start() {
          node.started = true;
        },
        stop() {
          node.stopped = true;
        },
      };
      nodes.push(node);
      return node;
    }
    createGain() {
      const node = {
        gain: {
          setValueAtTime(value) {
            gains.push(value);
          },
        },
        connect() {},
        disconnect() {},
      };
      return node;
    }
  }
  const api = load("src/shared/lib/admin-order-sound.ts", {
    AudioContext,
    window: new EventTarget(),
    fetch: async (url) => {
      assert.equal(url, "/sounds/new-order.mp3");
      fetches++;
      return { ok: !failFirstFetch || fetches > 1, arrayBuffer: async () => new ArrayBuffer(4) };
    },
    localStorage: {
      getItem: (key) => {
        if (storageBlocked) throw new Error("Unavailable");
        return storage.get(key) ?? null;
      },
      setItem: (key, value) => {
        if (storageBlocked) throw new Error("Unavailable");
        storage.set(key, value);
      },
    },
  });
  return {
    api,
    nodes,
    gains,
    get context() {
      return context;
    },
    get fetches() {
      return fetches;
    },
    get resumes() {
      return resumes;
    },
    setDecode: (callback) => {
      decode = callback;
    },
  };
};

test("navigating away while audio resumes skips the abandoned download and allows retry", async () => {
  const f = audioFixture();
  const controller = new AbortController();
  const activation = f.api.enableAdminOrderSound(controller.signal);
  controller.abort();
  assert.equal(await activation, false);
  assert.equal(f.fetches, 0);
  assert.equal(f.api.getAdminOrderAudioState().ready, false);
  assert.equal(await f.api.enableAdminOrderSound(), true);
  assert.equal(f.fetches, 1);
});

test("new-order sound is a valid bundled MP3", () => {
  const bytes = readFileSync(path.join(__dirname, "../public/sounds/new-order.mp3"));
  assert.ok(bytes.length > 1000);
  assert.equal(bytes.subarray(0, 3).toString(), "ID3");
});

test("polling never unlocks audio or queues historical sounds; activation loads the MP3 once", async () => {
  const f = audioFixture();
  assert.equal(await f.api.playAdminOrderSound(1), false);
  assert.equal(f.resumes, 0);
  assert.equal(f.fetches, 0);
  assert.equal(await f.api.enableAdminOrderSound(), true);
  assert.equal(f.api.getAdminOrderAudioState().ready, true);
  assert.equal(f.nodes.length, 0);
  assert.equal(await f.api.playAdminOrderSound(0.5), true);
  assert.equal(f.nodes.length, 1);
  assert.equal(f.gains[0], 0.5);
  await f.api.playAdminOrderSound(0.5);
  assert.equal(f.fetches, 1);
  assert.equal(f.nodes[0].stopped, true);
});

test("device volume multiplies server volume and mute stops playback", async () => {
  const f = audioFixture();
  await f.api.enableAdminOrderSound();
  f.api.setAdminOrderDeviceVolume(0.4);
  assert.equal(await f.api.playAdminOrderSound(0.5), true);
  assert.equal(f.gains[0], 0.2);
  f.api.setAdminOrderDeviceVolume(0);
  assert.equal(f.nodes[0].stopped, true);
  assert.equal(await f.api.playAdminOrderSound(1), false);
  f.api.setAdminOrderDeviceVolume(1);
  assert.equal(await f.api.playAdminOrderSound(0), false);
  assert.equal(await f.api.playAdminOrderSound(NaN), false);
  assert.equal(f.nodes.length, 1);
});

test("audio blocking and download failure stay recoverable", async () => {
  const blocked = audioFixture({ blocked: true });
  assert.equal(await blocked.api.enableAdminOrderSound(), false);
  assert.equal(blocked.api.getAdminOrderAudioState().ready, false);
  const f = audioFixture({ failFirstFetch: true });
  assert.equal(await f.api.enableAdminOrderSound(), false);
  assert.equal(f.api.getAdminOrderAudioState().ready, false);
  assert.equal(await f.api.enableAdminOrderSound(), true);
  assert.equal(f.fetches, 2);
});

test("stop during decoding cancels a late playback", async () => {
  const f = audioFixture();
  await f.api.enableAdminOrderSound();
  const playing = f.api.playAdminOrderSound(1);
  f.api.stopAdminOrderSound();
  assert.equal(await playing, false);
  assert.equal(f.nodes.length, 0);
});

test("device mute works when local storage is unavailable", async () => {
  const f = audioFixture({ storageBlocked: true });
  await f.api.enableAdminOrderSound();
  f.api.setAdminOrderDeviceVolume(0);
  assert.equal(f.api.getAdminOrderAudioState().volume, 0);
  assert.equal(await f.api.playAdminOrderSound(1), false);
});

const monitorFixture = ({ hidden = false, settingsGate = null } = {}) => {
  const window = new EventTarget();
  const document = new EventTarget();
  document.visibilityState = hidden ? "hidden" : "visible";
  let tick;
  window.setInterval = (callback) => {
    tick = callback;
    return 1;
  };
  window.clearInterval = () => {};
  let cleanup;
  let token = "account-a";
  let ready = true;
  const requests = [];
  const plays = [];
  let settingsRequests = 0;
  let remoteVolume = 0.5;
  const api = load(
    "src/widgets/admin-order-sound/ui/AdminOrderSoundMonitor.tsx",
    { window, document },
    {
      react: {
        useEffect: (effect) => {
          cleanup = effect();
        },
      },
      "@/shared/api": { getStoredAdminAccessToken: () => token },
      "@/entities/admin-notification": {
        adminNotificationApi: {
          getSettings: async () => {
            settingsRequests++;
            if (settingsGate) return settingsGate.promise;
            return { admin_order_sound_enabled: true, admin_order_sound_volume: remoteVolume };
          },
        },
      },
      "@/entities/admin-order": {
        adminOrderApi: {
          getList: () => {
            const request = deferred();
            requests.push(request);
            return request.promise;
          },
        },
      },
      "@/shared/lib/admin-order-sound": {
        ADMIN_ORDER_SOUND_SETTINGS_CHANGED_EVENT: "settings-changed",
        getAdminOrderAudioState: () => ({ ready, volume: 1 }),
        enableAdminOrderSound: async () => true,
        playAdminOrderSound: async (volume) => {
          plays.push(volume);
          return true;
        },
        stopAdminOrderSound() {},
      },
    },
  );
  api.AdminOrderSoundMonitor();
  return {
    requests,
    plays,
    document,
    window,
    tick: () => tick(),
    cleanup: () => cleanup(),
    setToken: (value) => {
      token = value;
    },
    setReady: (value) => {
      ready = value;
    },
    remoteVolume: value => {
      remoteVolume = value;
      document.dispatchEvent(new Event("grocery-live:staff-settings"));
    },
    get settingsRequests() {
      return settingsRequests;
    },
    answer: async (index, id) => {
      requests[index].resolve({ items: id === null ? [] : [{ id }] });
      await flush();
    },
    settings: (enabled, volume = 0.5) =>
      window.dispatchEvent(new CustomEvent("settings-changed", { detail: { enabled, volume } })),
  };
};

test("existing orders and status refreshes are silent; a genuinely newer order sounds once", async () => {
  const f = monitorFixture();
  await flush();
  await f.answer(0, 10);
  void f.tick();
  await flush();
  await f.answer(1, 10);
  assert.equal(f.plays.length, 0);
  void f.tick();
  await flush();
  await f.answer(2, 11);
  assert.deepEqual(f.plays, [0.5]);
  void f.tick();
  await flush();
  await f.answer(3, 11);
  assert.equal(f.plays.length, 1);
  f.cleanup();
});

test("first order after an empty list sounds; deleting the newest does not", async () => {
  const f = monitorFixture();
  await flush();
  await f.answer(0, null);
  void f.tick();
  await flush();
  await f.answer(1, 8);
  assert.equal(f.plays.length, 1);
  void f.tick();
  await flush();
  await f.answer(2, 7);
  void f.tick();
  await flush();
  await f.answer(3, 8);
  assert.equal(f.plays.length, 1);
  f.cleanup();
});

test("blocked audio and disabled settings do not replay stale orders later", async () => {
  const f = monitorFixture();
  await flush();
  await f.answer(0, 1);
  f.setReady(false);
  void f.tick();
  await flush();
  await f.answer(1, 2);
  f.setReady(true);
  void f.tick();
  await flush();
  await f.answer(2, 2);
  assert.equal(f.plays.length, 0);
  f.settings(false);
  void f.tick();
  await flush();
  await f.answer(3, 3);
  assert.equal(f.plays.length, 0);
  f.settings(true, 0.7);
  void f.tick();
  await flush();
  await f.answer(4, 4);
  assert.deepEqual(f.plays, [0.7]);
  f.cleanup();
});

test("hidden pages defer polling; late responses after hiding and unmount are ignored", async () => {
  const f = monitorFixture({ hidden: true });
  await flush();
  assert.equal(f.settingsRequests, 0);
  assert.equal(f.requests.length, 0);
  f.document.visibilityState = "visible";
  void f.tick();
  await flush();
  await f.answer(0, 1);
  void f.tick();
  await flush();
  f.document.visibilityState = "hidden";
  await f.answer(1, 2);
  assert.equal(f.plays.length, 0);
  f.document.visibilityState = "visible";
  void f.tick();
  await flush();
  f.cleanup();
  await f.answer(2, 3);
  assert.equal(f.plays.length, 0);
});

test("account switching rejects old responses and resets the new account baseline", async () => {
  const f = monitorFixture();
  await flush();
  await f.answer(0, 1);
  void f.tick();
  await flush();
  f.setToken("account-b");
  await f.answer(1, 2);
  assert.equal(f.plays.length, 0);
  void f.tick();
  await flush();
  await f.answer(2, 50);
  assert.equal(f.plays.length, 0);
  void f.tick();
  await flush();
  await f.answer(3, 51);
  assert.equal(f.plays.length, 1);
  f.cleanup();
});

test("a delayed settings response cannot re-enable sound after it was disabled", async () => {
  const gate = deferred();
  const f = monitorFixture({ settingsGate: gate });
  f.settings(false);
  gate.resolve({ admin_order_sound_enabled: true, admin_order_sound_volume: 1 });
  await flush();
  await f.answer(0, 1);
  void f.tick();
  await flush();
  await f.answer(1, 2);
  assert.equal(f.plays.length, 0);
  f.cleanup();
});

test("phone volume changes are applied before a new order sounds, including during an order read", async () => {
  const f = monitorFixture();
  await flush();
  await f.answer(0, 1);
  f.remoteVolume(0.2);
  f.remoteVolume(0.35);
  assert.equal(f.settingsRequests, 1);
  void f.tick();
  await flush();
  await f.answer(1, 2);
  assert.equal(f.settingsRequests, 2);
  void f.tick();
  await flush();
  f.remoteVolume(0.85);
  await f.answer(2, 3);
  assert.deepEqual(f.plays, [0.35, 0.85]);
  f.cleanup();
});
