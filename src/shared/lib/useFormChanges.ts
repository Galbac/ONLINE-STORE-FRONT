"use client";

import { useUnsavedChanges } from "./useUnsavedChanges";
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";

function snapshot(form: HTMLFormElement) {
  return JSON.stringify(Array.from(form.elements).map(field => {
    if (field instanceof HTMLSelectElement) {
      // A separate action can persist this select without saving the rest of the draft.
      if (field.dataset.savedValue !== undefined) return field.value !== field.dataset.savedValue;
      return Array.from(field.selectedOptions, o => o.value);
    }
    if (field instanceof HTMLTextAreaElement) return field.value;
    if (!(field instanceof HTMLInputElement) || field.type === "file") return null;
    return field.type === "checkbox" || field.type === "radio" ? field.checked : field.value;
  }).filter(value => value !== null));
}

export type SaveResult = Promise<boolean | void> | void;
export function saveInTransition<T extends boolean | void>(
  start: (task: () => Promise<void>) => void,
  save: () => Promise<T>,
) {
  return new Promise<T>((resolve, reject) => {
    start(async () => {
      try { resolve(await save()); } catch (error) { reject(error); }
    });
  });
}

type Submit = (event: FormEvent<HTMLFormElement>, leaving: boolean) => SaveResult;

export function useFormChanges(saved: unknown, extraChanges = false, savedField?: unknown) {
  const ref = useRef<HTMLFormElement>(null);
  const baseline = useRef("");
  const [changed, setChanged] = useState(false);
  const leaving = useRef(false);
  const revision = useRef(0);
  const pending = useRef<Promise<boolean> | null>(null);
  const reset = () => {
    baseline.current = ref.current ? snapshot(ref.current) : "";
    setChanged(false);
  };
  useLayoutEffect(reset, [saved]);
  const check = () => {
    if (ref.current) setChanged(snapshot(ref.current) !== baseline.current);
  };

  useLayoutEffect(() => {
    if (savedField !== undefined) check();
  }, [savedField]);

  useUnsavedChanges(changed || extraChanges, async () => {
    if (pending.current) return pending.current;
    const form = ref.current;
    if (!form) return false;
    leaving.current = true;
    try {
      // Reuse the normal submission path, including native constraint validation.
      form.requestSubmit();
      if (!pending.current) {
        requestAnimationFrame(() => form.reportValidity());
        return false;
      }
      return await pending.current;
    } finally {
      leaving.current = false;
    }
  });

  const submit = (handler: Submit) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending.current) return;
    const submitted = revision.current;
    pending.current = Promise.resolve(handler(event, leaving.current))
      .then(result => {
        if (result !== true || revision.current !== submitted) return false;
        reset();
        return true;
      })
      .finally(() => { pending.current = null; });
  };
  const onChange = () => {
    revision.current++;
    queueMicrotask(check);
  };
  return { changed, submit, bindings: { ref, onChange } };
}
