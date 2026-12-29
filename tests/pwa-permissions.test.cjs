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
    require: (name) => {
      assert.ok(name in imports, `Unexpected import: ${name}`);
      return imports[name];
    },
    console: { warn() {}, error() {} },
    Event,
    CustomEvent,
    setTimeout,
    clearTimeout,
    ...globals,
  });
  return module.exports;
};

const flush = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const pushFixture = (choice = "granted", initial = "default") => {
  const calls = [];
  const auth = deferred();
  const subscription = {
    endpoint: "https://push.example/test",
    toJSON: () => ({ keys: { p256dh: "key", auth: "auth" } }),
  };
  const registration = { pushManager: { getSubscription: async () => subscription } };
  const api = load(
    "src/shared/lib/push-notifications.ts",
    {
      window: { PushManager: {}, Notification: {}, setTimeout, clearTimeout, dispatchEvent() {} },
      navigator: {
        userAgent: "test",
        serviceWorker: {
          getRegistration: async () => {
            calls.push("read");
            return registration;
          },
          register: async () => registration,
          ready: Promise.resolve(registration),
        },
      },
      Notification: {
        permission: initial,
        requestPermission: () => {
          calls.push("permission");
          return Promise.resolve(choice);
        },
      },
      localStorage: { getItem: () => null },
    },
    {
      "@/shared/api/client": {
        ensureAccessToken: () => {
          calls.push("auth");
          return auth.promise;
        },
        apiClient: {
          post: async () => calls.push("subscribe"),
          get: async () => ({ enabled: true, is_subscribed: true }),
        },
      },
    },
  );
  return { api, calls, auth };
};

test("permission is requested synchronously from the click, before asynchronous auth", async () => {
  const { api, calls, auth } = pushFixture();
  const result = api.subscribeToPush();
  assert.deepEqual(calls, ["permission"]);
  await flush();
  assert.deepEqual(calls, ["permission", "auth"]);
  auth.resolve();
  assert.equal((await result).success, true);
  assert.deepEqual(calls, ["permission", "auth", "subscribe"]);
});

test("denial gives settings guidance and does not subscribe", async () => {
  const { api, calls } = pushFixture("denied");
  const result = await api.subscribeToPush();
  assert.equal(result.success, false);
  assert.match(result.error, /настройках/);
  assert.deepEqual(calls, ["permission"]);
});

test("dismissing the native prompt does not report a permanent denial", async () => {
  const { api, calls } = pushFixture("default");
  const result = await api.subscribeToPush();
  assert.equal(result.success, false);
  assert.match(result.error, /позже/);
  assert.deepEqual(calls, ["permission"]);
});

test("an existing browser denial does not open a second permission request", async () => {
  const { api, calls } = pushFixture("denied", "denied");
  const result = await api.subscribeToPush();
  assert.equal(result.success, false);
  assert.match(result.error, /настройках/);
  assert.deepEqual(calls, []);
});

test("background checks and logout never access PushManager before permission is granted", async () => {
  for (const permission of ["default", "denied"]) {
    const { api, calls } = pushFixture(permission, permission);
    assert.equal(await api.getPushSubscription(), null);
    assert.equal(await api.isPushSubscribedForAccount(), false);
    assert.equal(await api.unsubscribeFromPush(), true);
    assert.deepEqual(calls, []);
  }
});

test("granted permission reconnects without another native prompt", async () => {
  const { api, calls, auth } = pushFixture("granted", "granted");
  const result = api.subscribeToPush();
  auth.resolve();
  assert.equal((await result).success, true);
  assert.deepEqual(calls, ["auth", "subscribe"]);
});

const soundFixture = (blocked = false, storageBlocked = false) => {
  const storage = new Map();
  let played = 0;
  let context;
  class AudioContext {
    constructor() {
      context = this;
      this.state = "suspended";
      this.currentTime = 0;
    }
    async resume() {
      if (blocked) throw new Error("Blocked");
      this.state = "running";
    }
    createOscillator() {
      return {
        frequency: { setValueAtTime() {} },
        connect() {},
        disconnect() {},
        start() {
          played++;
        },
        stop() {},
      };
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
        disconnect() {},
      };
    }
  }
  const api = load("src/shared/lib/notification-sound.ts", {
    AudioContext,
    window: new EventTarget(),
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
    storage,
    get played() {
      return played;
    },
    get context() {
      return context;
    },
  };
};

test("sound requires activation, plays a preview and respects mute and suspension", async () => {
  const f = soundFixture();
  f.api.playNotificationSound();
  assert.equal(f.played, 0);
  assert.equal(await f.api.enableNotificationSound(), true);
  assert.equal(f.played, 1);
  f.api.playNotificationSound();
  assert.equal(f.played, 2);
  f.context.state = "suspended";
  f.api.playNotificationSound();
  assert.equal(f.played, 2);
  f.api.disableNotificationSound();
  f.context.state = "running";
  f.api.playNotificationSound();
  assert.equal(f.played, 2);
  assert.equal(f.api.getNotificationSoundState().enabled, false);
});

test("blocked audio never reports enabled or plays a preview", async () => {
  const f = soundFixture(true);
  assert.equal(await f.api.enableNotificationSound(), false);
  assert.equal(f.api.getNotificationSoundState().enabled, false);
  assert.equal(f.played, 0);
});

test("restoring previously enabled sound from a gesture does not play a preview", async () => {
  const f = soundFixture();
  assert.equal(await f.api.enableNotificationSound(false), true);
  assert.equal(f.api.getNotificationSoundState().ready, true);
  assert.equal(f.played, 0);
});

test("sound remains usable for the session when storage is disabled", async () => {
  const f = soundFixture(false, true);
  assert.equal(await f.api.enableNotificationSound(), true);
  assert.equal(f.api.getNotificationSoundState().enabled, true);
  f.api.disableNotificationSound();
  assert.equal(f.api.getNotificationSoundState().enabled, false);
});

const monitorFixture = () => {
  const window = new EventTarget();
  const document = new EventTarget();
  document.visibilityState = "visible";
  let tick;
  window.setInterval = (callback) => {
    tick = callback;
    return 1;
  };
  window.clearInterval = () => {};
  const requests = [];
  let token = "account-a";
  let played = 0;
  let cleanup;
  const sound = { enabled: true, ready: true };
  const activations = [];
  const monitor = load(
    "src/widgets/notification-sound/NotificationSoundMonitor.tsx",
    { window, document },
    {
      react: {
        useEffect: (effect) => {
          cleanup = effect();
        },
      },
      "@/entities/notification": {
        notificationApi: {
          getList: (_params, account) => {
            const request = deferred();
            requests.push({ ...request, account });
            return request.promise;
          },
        },
      },
      "@/shared/ui/auth-guard": { getStoredAccessToken: () => token },
      "@/shared/lib/notification-sound": {
        NOTIFICATION_SOUND_CHANGED: "sound-changed",
        getNotificationSoundState: () => sound,
        enableNotificationSound: async (preview) => {
          activations.push(preview);
          return true;
        },
        playNotificationSound: () => {
          played++;
        },
      },
    },
  );
  monitor.NotificationSoundMonitor();
  return {
    requests,
    document,
    sound,
    activations,
    get played() {
      return played;
    },
    tick: () => tick(),
    cleanup: () => cleanup(),
    auth: (value) => {
      token = value;
      window.dispatchEvent(new Event("grocery-auth-changed"));
    },
  };
};

test("monitor ignores history, repeated polls and read notifications", async () => {
  const f = monitorFixture();
  f.requests[0].resolve({ items: [{ id: 8, is_read: false }] });
  await flush();
  assert.equal(f.played, 0);
  void f.tick(); // A pending request must not be duplicated.
  void f.tick();
  assert.equal(f.requests.length, 2);
  f.requests[1].resolve({ items: [{ id: 8, is_read: false }] });
  await flush();
  void f.tick();
  f.requests[2].resolve({ items: [{ id: 9, is_read: true }] });
  await flush();
  assert.equal(f.played, 0);
  void f.tick();
  f.requests[3].resolve({ items: [{ id: 10, is_read: false }] });
  await flush();
  assert.equal(f.played, 1);
  f.cleanup();
});

test("monitor rejects responses from an old account and after unmount", async () => {
  const f = monitorFixture();
  f.requests[0].resolve({ items: [{ id: 1 }] });
  await flush();
  void f.tick();
  f.auth("account-b");
  f.requests[1].resolve({ items: [{ id: 100 }] });
  await flush();
  assert.equal(f.played, 0);
  f.requests[2].resolve({ items: [{ id: 20 }] });
  await flush();
  assert.equal(f.played, 0);
  void f.tick();
  f.cleanup();
  f.requests[3].resolve({ items: [{ id: 21, is_read: false }] });
  await flush();
  assert.equal(f.played, 0);
});

test("monitor does not poll while the application is hidden", async () => {
  const f = monitorFixture();
  f.requests[0].resolve({ items: [] });
  await flush();
  f.document.visibilityState = "hidden";
  await f.tick();
  assert.equal(f.requests.length, 1);
  f.document.visibilityState = "visible";
  void f.tick();
  f.requests[1].resolve({ items: [{ id: 1, is_read: false }] });
  await flush();
  assert.equal(f.played, 1);
  f.cleanup();
});

test("sound restoration needs a gesture and a previous opt-in", () => {
  const f = monitorFixture();
  f.sound.ready = false;
  assert.equal(f.activations.length, 0);
  f.document.dispatchEvent(new Event("click"));
  assert.deepEqual(f.activations, [false]);
  f.sound.enabled = false;
  f.document.dispatchEvent(new Event("click"));
  assert.equal(f.activations.length, 1);
  f.auth(null);
  f.sound.enabled = true;
  f.document.dispatchEvent(new Event("click"));
  assert.equal(f.activations.length, 1);
  f.cleanup();
});

test("unsupported push and unavailable storage still allow the PWA sound setup", () => {
  const states = [];
  const effects = [];
  const hook = load(
    "src/hooks/usePushNotifications.ts",
    {
      window: {},
      localStorage: {
        getItem() {
          throw new Error("Unavailable");
        },
        setItem() {
          throw new Error("Unavailable");
        },
      },
    },
    {
      react: {
        useState: (value) => {
          const index = states.length;
          states.push(value);
          return [
            value,
            (next) => {
              states[index] = next;
            },
          ];
        },
        useEffect: (effect) => effects.push(effect),
        useCallback: (callback) => callback,
      },
      "@/shared/api/client": {},
      "@/shared/lib/pwa-setup": {},
      "@/shared/lib/push-notifications": { isPushSupported: () => false },
      "@/shared/ui": {},
    },
  );
  const result = hook.usePushNotifications();
  effects.forEach((effect) => effect());
  assert.equal(states[1], "unsupported");
  assert.equal(states[5], false);
  assert.doesNotThrow(result.dismissBanner);
  assert.equal(states[5], true);
});

test("staff push registration and logout leave the customer subscription alone", async () => {
  const calls = [];
  const origin = "https://shop.example";
  const root = { scope: origin + "/", pushManager: { getSubscription: () => calls.push("customer") } };
  const subscription = {
    endpoint: "https://push.example/staff",
    toJSON: () => ({ keys: { p256dh: "test", auth: "key" } }),
    unsubscribe: async () => { calls.push("removed"); return true; },
  };
  let current = root;
  const api = load("src/shared/lib/push-notifications.ts", {
    URL, Notification: { permission: "granted" },
    window: { PushManager: {}, Notification: {}, location: { origin }, setTimeout, clearTimeout, dispatchEvent() {} },
    navigator: { userAgent: "test", serviceWorker: {
      getRegistration: async () => current,
      ready: Promise.resolve(root),
      register: async (_, options) => {
        calls.push(options.scope);
        current = { scope: origin + options.scope, active: { state: "activated" },
          pushManager: { getSubscription: async () => subscription } };
        return current;
      },
    } },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  }, {
    "@/shared/api/client": { ensureAccessToken: () => calls.push("customer_auth") },
    "@/shared/api/adminClient": {
      getStoredAdminAccessToken: () => "staff",
      adminApiClient: {
        post: async (route, data) => calls.push([route, data.endpoint]),
        get: async () => ({ enabled: true, is_subscribed: true }),
      },
    },
  });
  assert.equal(await api.getPushSubscription("staff"), null);
  assert.equal(await api.unsubscribeFromPush("staff"), true);
  assert.deepEqual(calls, []);
  assert.equal((await api.subscribeToPush("staff")).success, true);
  assert.equal(await api.unsubscribeFromPush("staff"), true);
  assert.deepEqual(calls, [
    "/admin/push-device/",
    ["/api/notifications/push/subscribe", subscription.endpoint],
    ["/api/notifications/push/unsubscribe", subscription.endpoint],
    "removed",
  ]);
});
