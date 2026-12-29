"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { askToSave } from "@/shared/ui/action-dialog";

type Save = () => Promise<boolean>;
const editors = new Set<Save>();
let confirming = false;

export function useUnsavedChanges(changed: boolean, save: Save) {
  const latest = useRef(save);
  useLayoutEffect(() => { latest.current = save; });
  useLayoutEffect(() => {
    if (!changed) return;
    const persist = () => latest.current();
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    editors.add(persist);
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => {
      editors.delete(persist);
      window.removeEventListener("beforeunload", warnBeforeUnload);
    };
  }, [changed]);
}

export async function confirmNavigation() {
  if (confirming) return false;
  if (!editors.size) return true;
  confirming = true;
  const pending = Array.from(editors);
  try {
    return await askToSave(async () => {
      for (const save of pending) {
        if (!editors.has(save) || !await save()) return false;
      }
      return true;
    });
  } finally {
    confirming = false;
  }
}

export function guardNavigation(proceed: () => void) {
  if (!editors.size && !confirming) proceed();
  else void confirmNavigation().then(allowed => { if (allowed) proceed(); });
}

export function useNavigationGuard() {
  useEffect(() => {
    let replay: HTMLAnchorElement | null = null;
    const onClick = (event: MouseEvent) => {
      if (!editors.size || event.defaultPrevented || event.button !== 0 ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link === replay || link.hasAttribute("download") ||
          (link.target && link.target !== "_self") || !/^https?:$/.test(link.protocol)) return;
      if (link.origin !== location.origin ||
          (link.pathname === location.pathname && link.search === location.search)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      guardNavigation(() => {
        replay = link;
        try {
          if (link.isConnected) link.click();
          else location.assign(link.href);
        } finally {
          replay = null;
        }
      });
    };

    // A traversal changes the URL before popstate. Restore the editor entry
    // before Next can unmount it, then repeat the exact step after confirmation.
    const navigation = (window as Window & {
      navigation?: EventTarget & { currentEntry: { index: number } | null };
    }).navigation;
    let delta = -1;
    let restoring = 0;
    let allowed = false;
    const onNavigate = (event: Event) => {
      const { destination, navigationType, hashChange } = event as Event & {
        destination: { index: number }; navigationType: string; hashChange: boolean;
      };
      if (navigationType !== "traverse" || !navigation?.currentEntry) return;
      delta = hashChange ? 0 : destination.index - navigation.currentEntry.index;
    };
    const onPopState = (event: PopStateEvent) => {
      if (restoring) {
        event.stopImmediatePropagation();
        const step = restoring;
        restoring = 0;
        guardNavigation(() => { allowed = true; history.go(step); });
        return;
      }
      if (allowed || !editors.size || !delta) {
        allowed = false;
        return;
      }
      event.stopImmediatePropagation();
      restoring = delta;
      history.go(-delta);
    };
    navigation?.addEventListener("navigate", onNavigate);
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState, true);
      navigation?.removeEventListener("navigate", onNavigate);
    };
  }, []);
}
