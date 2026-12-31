"use client";

import { useLayoutEffect, useRef } from "react";

// Leave room for the fixed navigation when opening a conversation on a phone.
const navSpace = 96;

export function useLatestReply<T extends HTMLElement>(replyId: number | null | undefined, sendError: string) {
  const composer = useRef<T>(null);
  const latest = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLDivElement | null | undefined>(undefined);

  useLayoutEffect(() => {
    if (replyId === undefined) return;
    const current = latest.current;
    const last = previous.current;
    previous.current = current;
    if (!current || current === last || replyId === null) return;

    const viewport = window.visualViewport;
    const height = viewport?.height ?? window.innerHeight;
    const bottom = height + (viewport?.offsetTop ?? 0) - navSpace;
    // A live update must not pull someone away from an earlier message.
    if (last !== undefined && (!last?.isConnected || last.getBoundingClientRect().bottom > bottom)) return;
    const field = document.activeElement;
    const form = composer.current;
    if (field instanceof HTMLTextAreaElement && form?.contains(field)) {
      // With an open keyboard or a large draft, keep the text field visible first.
      const fits = form.getBoundingClientRect().bottom - field.getBoundingClientRect().top <= height - 2 * navSpace;
      const target = fits ? form : field;
      if (target.getBoundingClientRect().bottom > bottom) target.scrollIntoView({ block: "end" });
      return;
    }
    const rect = current.getBoundingClientRect();
    if (rect.bottom > bottom) {
      current.scrollIntoView({ block: rect.height > height - 2 * navSpace ? "start" : "center" });
    }
  }, [replyId]);

  useLayoutEffect(() => {
    const form = composer.current;
    if (!sendError || !form) return;
    // An inline error can push the retry button underneath the fixed tabs.
    const viewport = window.visualViewport;
    const bottom = (viewport?.height ?? window.innerHeight) + (viewport?.offsetTop ?? 0);
    const rect = form.getBoundingClientRect();
    const margin = parseFloat(getComputedStyle(form).scrollMarginBottom) || navSpace;
    if (rect.top < bottom && rect.bottom > bottom - margin) form.scrollIntoView({ block: "end" });
  }, [sendError]);

  return { latest, composer };
}
