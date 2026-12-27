"use client";

import { useEffect } from "react";

export function useFieldFeedback() {
  useEffect(() => {
    let submitted: HTMLFormElement | null = null;
    const remember = (event: Event) => {
      if (event.target instanceof HTMLFormElement) submitted = event.target;
    };
    const markInvalid = (event: Event) => {
      if (!(event.target instanceof HTMLElement)) return;
      event.target.dataset.apiInvalid = "true";
      event.target.setAttribute("aria-invalid", "true");
    };
    const reset = (event: Event) => {
      if (event.target instanceof HTMLElement && event.target.dataset.apiInvalid) {
        event.target.removeAttribute("aria-invalid");
        delete event.target.dataset.apiInvalid;
      }
    };
    const show = (event: Event) => {
      if (!submitted?.isConnected || !(event instanceof CustomEvent)) return;
      let first: HTMLElement | null = null;
      for (const error of event.detail) {
        if (!Array.isArray(error?.loc)) continue;
        const field = submitted.elements.namedItem(String(error.loc.at(-1)));
        if (!(field instanceof HTMLElement)) continue;
        field.dataset.apiInvalid = "true";
        field.setAttribute("aria-invalid", "true");
        first ??= field;
      }
      first?.scrollIntoView({ block: "center" });
    };
    const restrictNumber = (event: InputEvent) => {
      const field = event.target;
      if (!(field instanceof HTMLInputElement) || !event.data || field.dataset.validateOnSubmit) return;
      if (field.inputMode === "numeric" && /[^0-9]/.test(event.data) && field.type !== "tel") {
        event.preventDefault();
        return;
      }
      if (field.type !== "number") return;
      if (field.step === "1" && /[.,]/.test(event.data)) {
        event.preventDefault();
        return;
      }
      if (/[^0-9.,-]/.test(event.data) || (field.min && Number(field.min) >= 0 && event.data.includes("-"))) {
        event.preventDefault();
      }
    };
    document.addEventListener("beforeinput", restrictNumber, true);
    document.addEventListener("submit", remember, true);
    document.addEventListener("invalid", markInvalid, true);
    document.addEventListener("input", reset, true);
    window.addEventListener("grocery:invalid-fields", show);
    return () => {
      document.removeEventListener("beforeinput", restrictNumber, true);
      document.removeEventListener("submit", remember, true);
      document.removeEventListener("invalid", markInvalid, true);
      document.removeEventListener("input", reset, true);
      window.removeEventListener("grocery:invalid-fields", show);
    };
  }, []);
}
