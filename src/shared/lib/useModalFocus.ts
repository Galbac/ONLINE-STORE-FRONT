"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

const dialogs: HTMLElement[] = [];
let scrollLocks = 0;
let previousOverflow = "";
let previousPaddingRight = "";

export const useModalFocus = <T extends HTMLElement>(
  isOpen: boolean,
  onClose: () => void,
  canClose = true,
  returnFocusRef?: RefObject<HTMLElement | null>,
  lockScroll = true,
) => {
  const ref = useRef<T>(null);
  const actions = useRef({ onClose, canClose });
  actions.current = { onClose, canClose };

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!isOpen || !dialog) return;
    const previousFocus = returnFocusRef?.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    if (lockScroll) {
      // Lock the viewport without making body the scroll container for sticky headers.
      if (scrollLocks === 0) {
        const root = document.documentElement;
        previousOverflow = root.style.overflow;
        previousPaddingRight = root.style.paddingRight;
        const scrollbarWidth = window.innerWidth - root.clientWidth;
        if (scrollbarWidth > 0) {
          root.style.paddingRight = `${parseFloat(getComputedStyle(root).paddingRight) + scrollbarWidth}px`;
        }
        root.style.overflow = "hidden";
      }
      scrollLocks += 1;
    }
    dialogs.push(dialog);
    if (!dialog.hasAttribute("tabindex")) dialog.tabIndex = -1;
    const controls = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]',
    )).filter(element => element.tabIndex >= 0 && !element.matches(":disabled") &&
      !element.closest("[inert]") && element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility !== "hidden");
    const focusFirst = () => (controls()[0] ?? dialog).focus({ preventScroll: true });
    focusFirst();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (dialogs.at(-1) !== dialog || document.querySelector("dialog[open]")) return;
      if (event.key === "Escape" && event.target instanceof HTMLElement &&
        event.target.matches('[role="combobox"][aria-expanded="true"]')) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (actions.current.canClose) actions.current.onClose();
      }
      if (event.key !== "Tab") return;
      const elements = controls();
      event.preventDefault();
      const index = elements.findIndex(element => element === document.activeElement);
      const nextIndex = event.shiftKey
        ? (index <= 0 ? elements.length - 1 : index - 1)
        : (index + 1) % elements.length;
      (elements[nextIndex] ?? dialog).focus({ preventScroll: true });
    };
    const handleFocus = (event: FocusEvent) => {
      if (!document.querySelector("dialog[open]") && dialogs.at(-1) === dialog && event.target instanceof Node && !dialog.contains(event.target)) focusFirst();
    };
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("focusin", handleFocus);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("focusin", handleFocus);
      const index = dialogs.indexOf(dialog);
      if (index !== -1) dialogs.splice(index, 1);
      if (lockScroll) {
        scrollLocks -= 1;
        if (scrollLocks === 0) {
          document.documentElement.style.overflow = previousOverflow;
          document.documentElement.style.paddingRight = previousPaddingRight;
        }
      }
      const top = dialogs.at(-1);
      if (previousFocus?.isConnected && previousFocus.getClientRects().length && (!top || top.contains(previousFocus))) {
        previousFocus.focus({ preventScroll: true });
      } else {
        top?.focus({ preventScroll: true });
      }
    };
  }, [isOpen, returnFocusRef, lockScroll]);

  return ref;
};
