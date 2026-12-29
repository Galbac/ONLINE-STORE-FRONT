// Service Worker for GroceryStore PWA & Web Push
const CACHE_NAME = "grocery-store-cache-v7";
const STATIC_ASSETS = [
  "/offline.html",
  "/favicon.svg?v=20261129",
  "/apple-touch-icon.png?v=20261129",
  "/icons/icon-192x192.png?v=20261129",
  "/icons/icon-512x512.png?v=20261129",
  "/icons/badge-72x72.png?v=20261129"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      // Purge ALL caches on localhost or version update
      caches.keys().then((keys) =>
        Promise.all(
          keys.filter((key) => key.startsWith("grocery-store-cache-") && key !== CACHE_NAME).map((key) => caches.delete(key))
        )
      )
    ])
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (
    url.origin !== self.location.origin ||
    request.method !== "GET" ||
    url.pathname.startsWith("/api") ||
    url.pathname.startsWith("/_next") ||
    url.pathname.includes("/sw.js")
  ) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => {
      try {
        const offline = await caches.match("/offline.html");
        if (offline) return offline;
      } catch {
        // Storage can be unavailable or evicted while the app is offline.
      }
      return new Response("Нет подключения к интернету. Проверьте соединение и обновите страницу.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }));
    return;
  }

  if (STATIC_ASSETS.includes(url.pathname + url.search)) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        if (cachedResponse) return cachedResponse;
        return fetch(request).then((networkResponse) => {
          if (networkResponse.status === 200 && networkResponse.type === "basic") {
            const copy = networkResponse.clone();
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)));
          }
          return networkResponse;
        });
      })
    );
  }
});

// Push notification listener
self.addEventListener("push", (event) => {
  let data = {};
  if (event.data) {
    try {
      const payload = event.data.json();
      data = typeof payload === "string"
        ? { body: payload }
        : payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
    } catch (e) {
      data = { body: event.data.text() };
    }
  }

  const staff = self.registration.scope?.endsWith("/admin/push-device/");
  const url = data.url || data.data?.url || (staff ? "/admin" : "/profile/notifications");
  const title = data.title || (staff ? "Победа · Сотрудникам" : "Победа");
  const options = {
    body: data.body || "",
    icon: data.icon || "/icons/icon-192x192.png?v=20261129",
    ...(typeof data.image === "string" && data.image.startsWith("https://") ? { image: data.image } : {}),
    badge: data.badge || "/icons/badge-72x72.png?v=20261129",
    tag: data.tag || "grocery:" + url,
    renotify: true,
    vibrate: [100, 50, 100],
    data: {
      url,
      timestamp: Date.now(),
    },
    actions: [
      { action: "open", title: "Открыть" },
      { action: "close", title: "Закрыть" }
    ]
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  if (event.action === "close") {
    return;
  }

  let targetUrl = new URL("/", self.location.origin);
  try {
    const requestedUrl = new URL(event.notification.data?.url || "/", self.location.origin);
    if (requestedUrl.origin === self.location.origin) targetUrl = requestedUrl;
  } catch {
    // Invalid notification links open the storefront.
  }

  const isAdmin = (url) => url.pathname === "/admin" || url.pathname.startsWith("/admin/");
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const candidates = windows.filter((client) => {
      const url = new URL(client.url);
      return url.origin === targetUrl.origin && isAdmin(url) === isAdmin(targetUrl);
    });
    const exact = candidates.find((client) => client.url === targetUrl.href);
    if (exact) return exact.focus();

    // Never navigate away from an operator's form or a checkout in progress.
    const shop = candidates.find((client) => {
      const url = new URL(client.url);
      return !isAdmin(url) && ["/", "/catalog", "/search", "/profile", "/profile/notifications", "/profile/orders"].includes(url.pathname);
    });
    if (shop) {
      const navigated = await shop.navigate(targetUrl.href).catch(() => null);
      if (navigated) return navigated.focus();
    }
    return self.clients.openWindow(targetUrl.href);
  })());
});
