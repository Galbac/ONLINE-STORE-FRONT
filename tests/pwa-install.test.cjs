const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const load = (file, globals = {}, imports = {}) => {
  const module = { exports: {} };
  const source = ts.transpileModule(readFileSync(path.join(__dirname, "..", file), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  vm.runInNewContext(source, {
    module,
    exports: module.exports,
    URL,
    Event,
    CustomEvent,
    require: (name) => {
      assert.ok(name in imports, `Unexpected import: ${name}`);
      return imports[name];
    },
    ...globals,
  });
  return module.exports;
};
const flush = () => new Promise((resolve) => setImmediate(resolve));
const install = (globals = {}) => load("src/shared/lib/pwa-install/index.ts", globals);

test("device detection covers iPhone, Android, desktop and iPad desktop user agents", () => {
  const api = install();
  assert.equal(api.detectInstallPlatform("Mozilla iPhone"), "ios");
  assert.equal(api.detectInstallPlatform("Mozilla Android"), "android");
  assert.equal(api.detectInstallPlatform("Mozilla Macintosh", "MacIntel", 5), "ios");
  assert.equal(api.detectInstallPlatform("Mozilla Macintosh", "MacIntel", 0), "desktop");
  assert.equal(api.detectInstallPlatform("Mozilla Windows"), "desktop");
});

const renderInstallPage = (initialUserAgent) => {
  const React = require("react");
  const view = load(
    "src/widgets/pwa-install/ui/PwaInstallPage.tsx",
    {},
    {
      react: React,
      "react/jsx-runtime": require("react/jsx-runtime"),
      "next/image": ({ priority: _priority, unoptimized: _unoptimized, ...props }) =>
        React.createElement("img", props),
      "next/link": ({ prefetch: _prefetch, ...props }) => React.createElement("a", props),
      "lucide-react": require("lucide-react"),
      "@/shared/config": {
        STORE_INFO: { name: "Победа" },
        cn: (...values) => values.filter(Boolean).join(" "),
      },
      "@/shared/lib/push-notifications": {},
      "@/shared/lib/pwa-install": install(),
      "@/shared/lib/pwa-install/qr": {},
      "@/shared/ui/button/Button": { Button: (props) => React.createElement("button", props) },
    },
  );
  return require("react-dom/server").renderToStaticMarkup(
    React.createElement(view.PwaInstallPage, { initialUserAgent }),
  );
};

test("mobile first HTML contains the correct guide and no desktop QR or marketing", () => {
  for (const [agent, platform, label] of [
    ["Mozilla iPhone", "ios", "Для iPhone и iPad"],
    ["Mozilla Android", "android", "Для Android"],
  ]) {
    const html = renderInstallPage(agent);
    assert.ok(html.includes(`data-install-platform="${platform}"`));
    assert.ok(html.includes(label));
    assert.ok(!html.includes('id="install-qr-title"'));
    assert.ok(!html.includes("lg:grid-cols-[1fr_1.05fr]"));
    assert.ok(!html.includes("Быстрый доступ с главного экрана"));
    assert.ok(!html.includes("В список для чтения"));
    assert.match(html, /<details(?![^>]*\bopen\b)[^>]*>/);
    assert.ok(html.includes("Нужна другая инструкция?"));
  }
});

test("desktop first HTML selects computer instructions instead of defaulting to iPhone", () => {
  const windows = renderInstallPage("Mozilla Windows Chrome Safari");
  assert.ok(windows.includes("Для Windows"));
  assert.ok(windows.includes('id="install-qr-title"'));
  assert.ok(!windows.includes('aria-label="Пример пункта меню для установки"'));
  const safari = renderInstallPage("Mozilla Macintosh Version/18.0 Safari/605.1.15");
  assert.ok(safari.includes("Для macOS"));
  assert.ok(safari.includes("Добавить в Dock"));
});

test("anonymous mobile users can open install while customer and admin routes remain protected", () => {
  const makeResponse = (kind, url) => ({ kind, url, cookies: { delete() {} } });
  const api = load(
    "src/middleware.ts",
    { Headers },
    {
      "next/server": {
        NextResponse: {
          next: () => makeResponse("next"),
          redirect: (url) => makeResponse("redirect", url),
          json: () => makeResponse("json"),
        },
      },
      "@/shared/config/routes": load("src/shared/config/routes.ts"),
      "@/shared/lib/auth-token": { isAccessTokenValid: token => token === "staff-session" },
      "@/shared/lib/auth-token/guestPages": load("src/shared/lib/auth-token/guestPages.ts"),
      "@/shared/lib/device/isMobileUserAgent": load("src/shared/lib/device/isMobileUserAgent.ts"),
    },
  );
  const request = (pathname) => ({
    method: "GET",
    nextUrl: { clone: () => new URL(`https://shop.example${pathname}`) },
    headers: new Headers({ host: "shop.example", "user-agent": "Mozilla iPhone Mobile" }),
    cookies: { get: () => undefined },
  });
  assert.equal(api.middleware(request("/install")).kind, "next");
  assert.equal(api.middleware(request("/install/app")).kind, "next");
  const verify = api.middleware(request("/register/verify?code=123456&next=%2Fcart"));
  assert.equal(verify.kind, "redirect");
  assert.equal(verify.url.href, "https://shop.example/register");
  for (const pathname of ["/profile", "/cart", "/checkout", "/admin/orders"]) {
    assert.equal(api.middleware(request(pathname)).kind, "redirect", pathname);
  }
  for (const [path, destination] of [["/admin", "/admin/dashboard"], ["/admin/delivery", "/admin/delivery/settings"]]) {
    const guest = api.middleware(request(path));
    assert.equal(guest.url.pathname, "/admin/login");
    assert.equal(guest.url.searchParams.get("next"), path);
    const staff = request(path + "?store=3");
    staff.cookies.get = key => key === "admin_access_token" ? { value: "staff-session" } : undefined;
    const redirect = api.middleware(staff);
    assert.equal(redirect.kind, "redirect");
    assert.equal(redirect.url.href, "https://shop.example" + destination + "?store=3");
  }
  const matcher = new RegExp(`^${api.config.matcher.at(-1)}$`);
  assert.equal(matcher.test("/sounds/new-order.mp3"), false);
  assert.equal(matcher.test("/checkout"), true);
});

test("expired sessions preserve guest pages but still require login for personal data", () => {
  const { isGuestAccessiblePath } = load("src/shared/lib/auth-token/guestPages.ts");
  for (const mobile of [false, true]) {
    for (const path of ["/privacy", "/offer", "/install", "/register/verify", "/feedback"]) {
      assert.equal(isGuestAccessiblePath(path, mobile), true);
    }
    for (const path of ["/profile", "/profile/orders/17", "/checkout", "/cart", "/admin", "/favorites", "/feedback/archive"]) {
      assert.equal(isGuestAccessiblePath(path, mobile), false);
    }
  }
  for (const path of ["/", "/product/apples", "/catalog/fruit", "/search"]) {
    assert.equal(isGuestAccessiblePath(path, false), true);
    assert.equal(isGuestAccessiblePath(path, true), false);
  }
});

test("QR payload uses the current origin and ignores the old domain", () => {
  const api = install();
  const payloads = [];
  const qr = load(
    "src/shared/lib/pwa-install/qr.ts",
    {},
    {
      ".": api,
      "qrcode-generator": () => ({
        addData: (value) => payloads.push(value),
        make() {},
        createSvgTag: () => '<svg xmlns="http://www.w3.org/2000/svg"/>',
      }),
    },
  );
  for (const origin of ["https://new-shop.example", "http://localhost:3000"]) {
    const result = qr.createInstallQr(origin);
    assert.equal(result.url, `${origin}/install`);
    assert.equal(payloads.at(-1), result.url);
    const shared = qr.createInstallQr(origin, "/install/app");
    assert.equal(shared.url, origin + "/install/app");
    assert.equal(payloads.at(-1), shared.url);
    assert.match(result.image, /^data:image\/svg\+xml/);
  }
});

test("native install prompt is consumed once and state changes are announced", async () => {
  const window = new EventTarget();
  const api = install({ window });
  let changes = 0;
  let prompts = 0;
  window.addEventListener(api.PWA_INSTALL_PROMPT_CHANGED, () => changes++);
  api.setGlobalDeferredPrompt({
    prompt: async () => {
      prompts++;
    },
    userChoice: Promise.resolve({ outcome: "accepted" }),
  });
  const first = api.triggerInstallPrompt();
  assert.equal(await api.triggerInstallPrompt(), "unsupported");
  assert.equal(await first, "accepted");
  assert.equal(prompts, 1);
  assert.equal(changes, 2);
});

const setupFixture = ({
  permission = "default",
  choice = "granted",
  supported = true,
  sound = true,
  storageBlocked = false,
} = {}) => {
  const calls = [];
  const window = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  const storage = new Map();
  const push = load("src/shared/lib/push-notifications.ts", {
    window,
    Notification: {
      permission,
      requestPermission: async () => {
        calls.push("permission");
        return choice;
      },
    },
  }, { "@/shared/api/client": {} });
  const api = load(
    "src/shared/lib/pwa-setup.ts",
    {
      window,
      localStorage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => {
          if (storageBlocked) throw new Error("Quota exceeded");
          storage.set(key, value);
        },
      },
    },
    {
      "./notification-sound": {
        enableNotificationSound: async () => {
          calls.push("sound");
          return sound;
        },
      },
      "./push-notifications": { ...push, isPushSupported: () => supported },
    },
  );
  return { api, calls, window };
};

test("first launch starts both permission and sound APIs in one gesture, even before login", async () => {
  const f = setupFixture();
  assert.equal(f.api.isPwaSetupComplete(), false);
  assert.deepEqual(f.calls, []);
  let connects = 0;
  f.window.addEventListener(f.api.PWA_SETUP_CHANGED_EVENT, () => {
    assert.equal(f.api.hasPwaPushOptIn(), true);
    connects++;
  });
  const result = f.api.configurePwaPermissions();
  assert.deepEqual(f.calls, ["permission", "sound"]);
  assert.equal((await result).notifications, "granted");
  assert.equal(connects, 1);
  assert.equal(f.api.isPwaSetupComplete(), false);
  f.api.completePwaSetup();
  assert.equal(f.api.isPwaSetupComplete(), true);
});

test("leaving setup while the system prompt is open ignores a late grant", async () => {
  let answer;
  const f = setupFixture({ choice: new Promise((resolve) => { answer = resolve; }) });
  const controller = new AbortController();
  const result = f.api.configurePwaPermissions(controller.signal);
  assert.deepEqual(f.calls, ["permission", "sound"]);
  controller.abort();
  f.api.completePwaSetup();
  answer("granted");
  await result;
  assert.equal(f.api.hasPwaPushOptIn(), false);
  assert.equal(f.api.isPwaSetupComplete(), true);
});

test("denied permissions are not requested repeatedly; sound can still be enabled", async () => {
  const f = setupFixture({ permission: "denied" });
  const result = await f.api.configurePwaPermissions();
  assert.equal(result.notifications, "denied");
  assert.equal(result.sound, true);
  assert.deepEqual(f.calls, ["sound"]);
  assert.equal(f.api.hasPwaPushOptIn(), false);
});

test("unsupported push and blocked sound report their individual outcomes", async () => {
  const f = setupFixture({ supported: false, sound: false });
  const result = await f.api.configurePwaPermissions();
  assert.equal(result.notifications, "unsupported");
  assert.equal(result.sound, false);
  assert.equal(f.api.hasPwaPushOptIn(), false);
});

test("setup and explicit opt-out remain effective when storage writes fail", async () => {
  const f = setupFixture({ storageBlocked: true });
  await f.api.configurePwaPermissions();
  assert.equal(f.api.hasPwaPushOptIn(), true);
  f.api.setPwaPushOptIn(false);
  assert.equal(f.api.hasPwaPushOptIn(), false);
  f.api.completePwaSetup();
  assert.equal(f.api.isPwaSetupComplete(), true);
});

test("after login, a first-launch opt-in connects push without a previous subscription", async () => {
  const window = new EventTarget();
  const effects = [];
  let token = null;
  let optedIn = true;
  let subscriptions = 0;
  const hook = load(
    "src/hooks/usePushNotifications.ts",
    {
      window,
      Notification: { permission: "granted" },
      localStorage: { getItem: () => null },
    },
    {
      react: {
        useEffect: (effect) => effects.push(effect),
        useState: (initial) => [initial, () => {}],
        useCallback: (callback) => callback,
      },
      "@/shared/api/client": {},
      "@/shared/ui": { getStoredAccessToken: () => token, getStoredRefreshToken: () => null },
      "@/shared/lib/pwa-setup": {
        PWA_SETUP_CHANGED_EVENT: "setup",
        hasPwaPushOptIn: () => optedIn,
      },
      "@/shared/lib/push-notifications": {
        isPushSupported: () => true,
        isPushSubscribedForAccount: async () => false,
        getPushSubscription: async () => null,
        subscribeToPush: async () => {
          subscriptions++;
          return { success: true };
        },
      },
    },
  );
  hook.usePushNotifications({ reconnect: true });
  hook.usePushNotifications();
  const cleanups = effects.map((effect) => effect());
  await flush();
  assert.equal(subscriptions, 0);
  token = "signed-in-account";
  window.dispatchEvent(new Event("grocery-auth-changed"));
  await flush();
  assert.equal(subscriptions, 1);
  optedIn = false;
  window.dispatchEvent(new Event("grocery-auth-changed"));
  await flush();
  assert.equal(subscriptions, 1);
  cleanups.forEach((cleanup) => cleanup?.());
});

test("shared app link selects the recipient's store and picks up changes without caching", async () => {
  const apple = "https://apps.apple.com/ru/app/магазин/id123456789?l=ru";
  const google = "https://play.google.com/store/apps/details?id=ru.pobeda.pobeda&hl=ru";
  let agent = "iPhone";
  let settings = { app_store_url: apple, google_play_url: google };
  const page = load("src/app/install/app/page.tsx", {
    AbortSignal,
    fetch: async (url, options) => {
      assert.equal(url.href, "https://example.test/api/settings");
      assert.equal(options.cache, "no-store");
      if (!settings) throw Error("offline");
      return { ok: true, json: async () => ({ mobile_home: settings }) };
    },
  }, {
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/headers": { headers: () => new Headers({ "user-agent": agent }) },
    "next/navigation": { redirect: url => { throw new Error(url); } },
    "@/shared/api/endpoints": { API_BASE_URL: "https://example.test", API_ENDPOINTS: { ADMIN: { PUBLIC_SETTINGS: "/api/settings" } } },
    "@/shared/lib/pwa-install": install(),
    "@/shared/lib/pwa-install/appStores": load("src/shared/lib/pwa-install/appStores.ts"),
    "@/widgets/pwa-install": { AppStoreChoice: "div" },
  }).default;
  const open = (params = {}) => page({ searchParams: Promise.resolve(params) });
  const redirects = url => assert.rejects(open(), error => error.message === url);
  await redirects(new URL(apple).href);
  agent = "iPad";
  await redirects(new URL(apple).href);
  agent = "Android";
  await redirects(google);
  const choice = await open({ platform: "choose" });
  assert.equal(choice.props.choose, true);
  assert.equal(choice.props.links.ios, new URL(apple).href);
  assert.equal(choice.props.links.android, google);
  settings.google_play_url = google + "&referrer=invite";
  await redirects(settings.google_play_url);
  settings.google_play_url = null;
  await redirects("/install");
  settings.google_play_url = "https://play.google.com.evil.example/store/apps/details?id=a.b";
  await redirects("/install");
  agent = "Mozilla Windows";
  assert.equal((await open()).props.links.android, null);
  settings = null;
  agent = "iPhone";
  await redirects("/install");
});

test("store fields reject unrelated URLs and wrong platforms", () => {
  const { storeListing } = load("src/shared/lib/pwa-install/appStores.ts");
  for (const bad of ["http://apps.apple.com/app/id123", "https://apps.apple.com@bad.example/app/id123",
    "https://apps.apple.com/app/name", "https://play.google.com/store/apps/details?id=a.b"]) {
    assert.equal(storeListing("ios", bad), null);
  }
  for (const bad of ["javascript:foo", "https://play.google.com/store/apps/details?id=a.b&id=c.d",
    "https://play.google.com/store/apps/details", "https://apps.apple.com/app/id123"]) {
    assert.equal(storeListing("android", bad), null);
  }
});
