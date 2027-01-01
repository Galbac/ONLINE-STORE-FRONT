"use client";

import { useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef } from "react";

type Props = ComponentPropsWithoutRef<"button"> & {
  check?: (form: HTMLFormElement) => boolean;
};

function complete(form: HTMLFormElement) {
  for (const field of Array.from(form.elements)) {
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement)) continue;
    if (!field.willValidate) continue;
    if (!field.validity.valid) return false;
    if (field instanceof HTMLSelectElement || ["radio", "checkbox", "file"].includes(field.type)) continue;
    const text = field.value.trim();
    if (field.required && !text) return false;
    if (text && field.minLength > text.length) return false;
    if (field.type === "email" && text && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return false;
  }
  return true;
}

// Uncontrolled admin forms also save via requestSubmit() when leaving the page.
export function ReadySubmit({ check, disabled, ...props }: Props) {
  const ref = useRef<HTMLButtonElement>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const valid = () => complete(form) && (!check || check(form));
    const refresh = () => setReady(valid());
    const afterChange = () => queueMicrotask(refresh);
    const guard = (event: SubmitEvent) => {
      if (valid()) return;
      event.preventDefault();
      event.stopPropagation();
    };
    refresh();
    form.addEventListener("submit", guard, true);
    form.addEventListener("input", afterChange);
    form.addEventListener("change", afterChange);
    form.addEventListener("reset", afterChange);
    const observer = new MutationObserver(refresh);
    observer.observe(form, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ["required", "disabled", "value", "checked", "min", "max", "pattern", "step", "minlength"],
    });
    return () => {
      observer.disconnect();
      form.removeEventListener("submit", guard, true);
      form.removeEventListener("input", afterChange);
      form.removeEventListener("change", afterChange);
      form.removeEventListener("reset", afterChange);
    };
  });

  return <button {...props} type="submit" ref={ref} disabled={disabled || !ready} />;
}
