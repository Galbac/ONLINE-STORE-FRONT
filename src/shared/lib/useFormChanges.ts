"use client";

import { useLayoutEffect, useRef, useState } from "react";

function snapshot(form: HTMLFormElement) {
  return JSON.stringify(Array.from(form.elements).map(field => {
    if (field instanceof HTMLSelectElement) return Array.from(field.selectedOptions, o => o.value);
    if (field instanceof HTMLTextAreaElement) return field.value;
    if (!(field instanceof HTMLInputElement) || field.type === "file") return null;
    return field.type === "checkbox" || field.type === "radio" ? field.checked : field.value;
  }));
}

export function useFormChanges(saved: unknown) {
  const ref = useRef<HTMLFormElement>(null);
  const baseline = useRef("");
  const [changed, setChanged] = useState(false);
  useLayoutEffect(() => {
    baseline.current = ref.current ? snapshot(ref.current) : "";
    setChanged(false);
  }, [saved]);
  const check = () => {
    if (ref.current) setChanged(snapshot(ref.current) !== baseline.current);
  };
  return { changed, bindings: { ref, onChange: () => queueMicrotask(check) } };
}
