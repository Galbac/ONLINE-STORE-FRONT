"use client";

import { supportReady, supportResponse, supportClosed } from "@/shared/api/supportSocket";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useCartStore } from "@/entities/cart";
import { useFavoritesStore } from "@/entities/favorite";
import { API_BASE_URL } from "@/shared/api/endpoints";
import { apiClient, ensureAccessToken } from "@/shared/api/client";
import { getStoredAdminAccessToken } from "@/shared/api/adminClient";
import { getStoredAccessToken, getStoredRefreshToken } from "@/shared/ui";

const publicTopics = ["catalog", "banners", "settings", "delivery", "coupons", "reviews"];
const personal = ["orders", "cart", "favorites", "notifications", "account", "addresses", "loyalty", "support"];
const staff = ["staff-orders", "staff-account", "staff-support", "staff-moderation", "staff-settings", "staff-uploads", "integration"];

export function useRealtime(admin: boolean, disabled: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (disabled || typeof WebSocket === "undefined") return;
    const url = new URL("/api/ws", new URL(API_BASE_URL || "/", window.location.origin));
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const token = () => (admin ? getStoredAdminAccessToken() : getStoredAccessToken()) ?? "";
    let socket: WebSocket | undefined;
    let active = true;
    let retry = 0;
    let watchdog = 0;
    let flushTimer = 0;
    let navigationTimer = 0;
    let cartTimer = 0;
    let readAtCartEvent = 0;
    let backoff = 1000;
    let credential = "";
    let catchUp = false;
    const pending = new Set<string>();

    function updateCart() {
      window.clearTimeout(cartTimer);
      if (!credential || token() !== credential) return;
      if (navigationTimer || document.hidden) {
        pending.add("cart");
        return;
      }
      const cart = useCartStore.getState();
      // A successful fresh read started after the latest event already includes that change.
      if (cart.confirmedFreshRead > readAtCartEvent) return;
      if (cart.pendingAction || cart.isLoading) cartTimer = window.setTimeout(updateCart, 500);
      else void cart.fetchCart(true);
    }

    function flush() {
      flushTimer = 0;
      if (navigationTimer || !pending.size || document.hidden || credential !== token()) return;
      const topics = new Set(pending);
      pending.clear();
      const has = (...names: string[]) => names.some(name => topics.has(name));
      const path = location.pathname;
      for (const name of topics) document.dispatchEvent(new Event("grocery-live:" + name));
      document.dispatchEvent(new CustomEvent("grocery-live", { detail: topics }));
      if (admin) {
        window.dispatchEvent(new Event("admin:counts-updated"));
        if ((has("staff-account") && ["/admin/dashboard", "/admin"].includes(path)) ||
            (has("catalog") && /^\/admin\/(products|discounts)$/.test(path)) ||
            (has("staff-account", "staff-orders") && /^\/admin\/(users|staff)(\/\d+)?$/.test(path)) ||
            (has("integration") && path === "/admin/integration/1c/logs") ||
            (has("delivery") && path.startsWith("/admin/delivery")) ||
            (has("coupons", "staff-orders") && path === "/admin/promo-codes")) router.refresh();
        return;
      }
      if (credential) {
        const cartVisible = path === "/cart" || path === "/checkout";
        if (has("cart") || (has("catalog", "coupons") && (cartVisible || useCartStore.getState().cart.items.length > 0))) {
          updateCart();
        }
        if (has("favorites") || (has("catalog") && path.endsWith("/favorites"))) {
          void useFavoritesStore.getState().fetchFavorites({ background: true });
        }
        if (has("notifications")) window.dispatchEvent(new Event("customer-notifications-changed"));
      }
      if (has("catalog", "reviews", "banners", "coupons") && /^\/(?:$|catalog|search|product\/)/.test(path)) router.refresh();
    }
    function close(force = false) {
      window.clearTimeout(retry);
      window.clearTimeout(watchdog);
      window.clearTimeout(flushTimer);
      window.clearTimeout(cartTimer);
      pending.clear();
      flushTimer = 0;
      delete document.documentElement.dataset.live;
      const old = socket;
      socket = undefined;
      if (old) supportClosed(old);
      // Do not abort the handshake during navigation or a session switch.
      // A superseded connection must close before it sends any credentials.
      if (!force && old?.readyState === WebSocket.CONNECTING) {
        old.onopen = () => old.close();
      } else {
        old?.close();
      }
    }
    function schedule() {
      if (!active) return;
      catchUp = true;
      window.clearTimeout(retry);
      retry = window.setTimeout(connect, backoff + Math.random() * 400);
      backoff = Math.min(30000, backoff * 2);
    }
    function connect() {
      if (!active) return;
      const nextToken = token();
      // Authentication is sent only on open, so a login during the handshake can reuse this socket.
      if (nextToken && socket && socket.readyState === WebSocket.CONNECTING) {
        credential = nextToken;
        return;
      }
      close();
      credential = nextToken;
      if (admin && !credential) return;
      if (!admin && !credential && getStoredRefreshToken()) {
        void ensureAccessToken().then(value => {
          if (!socket && value) connect();
          else if (!socket) schedule();
        }).catch(schedule);
        return;
      }
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        schedule();
        return;
      }
      socket = ws;
      const reset = () => {
        window.clearTimeout(watchdog);
        watchdog = window.setTimeout(() => { close(true); schedule(); }, 50000);
      };
      reset();
      ws.onopen = () => {
        if (socket === ws) ws.send(JSON.stringify({ token: credential }));
      };
      ws.onmessage = event => {
        if (socket !== ws) return;
        if (credential !== token()) { connect(); return; }
        reset();
        const data = JSON.parse(event.data);
        if (data.request_id) {
          supportResponse(ws, data);
          return;
        }
        if (!admin && ((data.ready && catchUp) ||
            data.topics?.some((name: string) => ["cart", "coupons", "catalog"].includes(name)))) {
          const cart = useCartStore.getState();
          readAtCartEvent = cart.readVersion;
          if (location.pathname === "/checkout" && cart.isLoading && !cart.pendingAction && !navigationTimer && !document.hidden) {
            cart.invalidatePendingRead();
          }
        }
        if (data.ready) {
          supportReady(ws, credential, admin);
          document.documentElement.dataset.live = "1";
          backoff = 1000;
          if (catchUp) {
            for (const name of [...publicTopics, ...(admin ? staff : credential ? personal : [])]) pending.add(name);
          }
          catchUp = false;
        }
        for (const name of data.topics ?? []) pending.add(name);
        if (pending.size && !flushTimer) flushTimer = window.setTimeout(flush, 300);
      };
      ws.onclose = async event => {
        if (socket !== ws) return;
        const previous = credential;
        close();
        if (event.code === 4401 && !admin && previous && previous === token() && getStoredRefreshToken()) {
          await apiClient.refreshBrowserTokens(previous).catch(() => null);
        }
        if (!socket) schedule();
      };
    }
    const change = () => {
      const next = token();
      if (credential === next) return;
      if (next && socket?.readyState === WebSocket.CONNECTING) {
        credential = next;
        return;
      }
      // Invalidate the previous account immediately. WebKit can drop a new handshake
      // while closing the old socket and reloading the account in the same frame.
      close();
      credential = next;
      if (document.visibilityState !== "hidden") retry = window.setTimeout(connect, 120);
    };
    const resume = () => {
      if (document.hidden) return;
      if (!socket || credential !== token()) connect();
      else if (!flushTimer) flush();
    };
    const clearNavigation = () => {
      window.clearTimeout(navigationTimer);
      navigationTimer = 0;
    };
    // WebKit rejects refresh requests between beforeunload and pagehide.
    // Keep the batch if an unsaved form or a download cancels navigation.
    const leaving = () => {
      clearNavigation();
      navigationTimer = window.setTimeout(() => {
        navigationTimer = 0;
        resume();
      }, 1500);
    };
    const suspend = () => { clearNavigation(); close(); catchUp = true; };
    connect();
    window.addEventListener("grocery-auth-changed", change);
    window.addEventListener("storage", change);
    window.addEventListener("online", resume);
    window.addEventListener("beforeunload", leaving);
    window.addEventListener("pagehide", suspend);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      clearNavigation();
      close();
      window.removeEventListener("grocery-auth-changed", change);
      window.removeEventListener("storage", change);
      window.removeEventListener("online", resume);
      window.removeEventListener("beforeunload", leaving);
      window.removeEventListener("pagehide", suspend);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [admin, disabled, router]);
}
