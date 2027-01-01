"use client";

import { useEffect } from "react";
import { localizeErrorMessage } from "./format/localize-error";

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function isControl(field: unknown): field is Control {
  return field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement;
}

function validationMessage(field: Control) {
  const state = field.validity;
  if (state.customError) return field.validationMessage;
  if (state.valueMissing) return field.type === "checkbox" ? "Подтвердите выбор" : "Заполните поле";
  if (field.type === "email") return "Проверьте адрес электронной почты";
  if (state.rangeUnderflow && field instanceof HTMLInputElement) return "Минимум — " + field.min;
  if (state.rangeOverflow && field instanceof HTMLInputElement) return "Максимум — " + field.max;
  if (state.patternMismatch && field.title) return field.title;
  if (state.badInput || state.stepMismatch) return "Проверьте формат числа";
  return "Проверьте значение поля";
}

export function useFieldFeedback() {
  useEffect(() => {
    let submitted: HTMLFormElement | null = null;
    let sequence = 0;
    const clear = (field: Control) => {
      const id = field.dataset.apiInvalid;
      if (!id) return;
      document.getElementById(id)?.remove();
      const descriptions = field.getAttribute("aria-describedby")?.split(/\s+/).filter(value => value !== id);
      if (descriptions?.length) field.setAttribute("aria-describedby", descriptions.join(" "));
      else field.removeAttribute("aria-describedby");
      field.removeAttribute("aria-invalid");
      delete field.dataset.apiInvalid;
    };
    const mark = (field: Control, text: string) => {
      clear(field);
      if (field.type === "hidden" || field.getAttribute("aria-invalid") === "true") return;
      const anchor = field.closest("[data-feedback-anchor], [data-field-group], [class*='focus-within:border'], [class*='focus-within:ring']") ?? field;
      const hint = document.createElement("span");
      hint.id = "field-feedback-" + ++sequence;
      hint.className = "mt-1 block text-xs font-medium text-red-700";
      hint.setAttribute("role", "alert");
      hint.textContent = text;
      anchor.after(hint);
      field.dataset.apiInvalid = hint.id;
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", [field.getAttribute("aria-describedby"), hint.id].filter(Boolean).join(" "));
    };
    const remember = (event: Event) => {
      if (!(event.target instanceof HTMLFormElement)) return;
      submitted = event.type === "reset" ? null : event.target;
      for (const field of Array.from(event.target.elements)) if (isControl(field)) clear(field);
    };
    const markInvalid = (event: Event) => {
      if (isControl(event.target)) mark(event.target, validationMessage(event.target));
    };
    const reset = (event: Event) => {
      if (isControl(event.target)) clear(event.target);
    };
    const show = (event: Event) => {
      if (!submitted?.isConnected || !(event instanceof CustomEvent) || !Array.isArray(event.detail)) return;
      let first: Control | null = null;
      for (const error of event.detail) {
        if (!Array.isArray(error?.loc) || error.loc[0] !== "body" || error.loc.length < 2) continue;
        const path = error.loc.slice(1);
        const field = submitted.elements.namedItem(path.join(".")) ??
          submitted.elements.namedItem(String(path.at(-1)));
        if (!isControl(field) || field.disabled || field.type === "hidden") continue;
        mark(field, typeof error.msg === "string" ? localizeErrorMessage(error.msg) : "Проверьте значение поля");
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
    document.addEventListener("reset", remember, true);
    document.addEventListener("invalid", markInvalid, true);
    document.addEventListener("input", reset, true);
    window.addEventListener("grocery:invalid-fields", show);
    return () => {
      document.removeEventListener("beforeinput", restrictNumber, true);
      document.removeEventListener("submit", remember, true);
      document.removeEventListener("reset", remember, true);
      document.removeEventListener("invalid", markInvalid, true);
      document.removeEventListener("input", reset, true);
      window.removeEventListener("grocery:invalid-fields", show);
    };
  }, []);
}
