"use client";

import { createRoot } from "react-dom/client";

type ConfirmationOptions = { accept?: string; cancel?: string; preview?: string | null };

function ask(message: string, initial?: string, options?: ConfirmationOptions) {
  const dialog = document.createElement("dialog");
  dialog.className = "action-confirm m-auto w-[min(92vw,26rem)] rounded-2xl bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-900/45";
  dialog.setAttribute("aria-label", message);
  document.body.append(dialog);
  const root = createRoot(dialog);
  return new Promise<string | null>(resolve => {
    dialog.onclose = () => {
      const result = dialog.returnValue === "ok" ? dialog.querySelector("input")?.value ?? "ok" : null;
      root.unmount();
      dialog.remove();
      resolve(result);
    };
    const destructive = /удалить|отменить|вернуть|^заблокировать/i.test(message);
    root.render(
      <form method="dialog" className="space-y-5" ref={element => {
        if (element && !dialog.open) dialog.showModal();
      }}>
        <p className="whitespace-pre-line text-base font-bold [overflow-wrap:anywhere]">
          {options?.preview && (
            <span
              role="img"
              aria-label="Выбранное фото"
              className="mb-4 block h-[min(24dvh,10rem)] rounded-xl bg-slate-50 bg-contain bg-center bg-no-repeat"
              style={{ backgroundImage: `url(${JSON.stringify(options.preview)})` }}
            />
          )}
          {message.split("\n")[0]}
          {message.includes("\n") && (
            <span className="mt-2 block text-sm font-medium text-slate-600">{message.slice(message.indexOf("\n") + 1)}</span>
          )}
        </p>
        {initial !== undefined && <input aria-label="Ссылка" autoFocus defaultValue={initial} className="w-full rounded-lg border p-3" />}
        <div className="flex justify-end gap-3 text-sm font-bold">
          <button type="button" className="min-h-11 rounded-xl border px-4 py-2" onClick={() => dialog.close()}>{options?.cancel ?? "Отмена"}</button>
          <button type="submit" value="ok" className={`min-h-11 rounded-xl px-4 py-2 text-white ${destructive ? "bg-rose-700" : "bg-emerald-700"}`}>
            {options?.accept ?? (message.startsWith("Удалить") ? "Удалить" : "Подтвердить")}
          </button>
        </div>
      </form>
    );
  });
}

export const confirmAction = async (message: string, options?: ConfirmationOptions) =>
  (await ask(message, undefined, options)) !== null;
export const promptLink = (message: string, initial: string) => ask(message, initial);

export function askToSave(save: () => Promise<boolean>) {
  const dialog = document.createElement("dialog");
  dialog.className = "m-auto w-[min(92vw,31rem)] rounded-2xl bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-900/45";
  dialog.setAttribute("aria-labelledby", "unsaved-title");
  dialog.setAttribute("aria-describedby", "unsaved-description");
  document.body.append(dialog);
  const root = createRoot(dialog);
  return new Promise<boolean>(resolve => {
    let saving = false;
    dialog.oncancel = event => {
      if (saving) event.preventDefault();
    };
    dialog.onclose = () => {
      root.unmount();
      dialog.remove();
      resolve(dialog.returnValue === "leave");
    };
    const persist = async () => {
      if (saving) return;
      saving = true;
      render();
      try {
        dialog.close(await save() ? "leave" : "");
      } catch {
        dialog.close();
      }
    };
    const render = () => root.render(
      <div ref={node => { if (node && !dialog.open) dialog.showModal(); }}>
        <h2 id="unsaved-title" className="text-xl font-bold">Сохранить изменения?</h2>
        <p id="unsaved-description" className="mt-2 text-sm leading-6 text-slate-600">
          Если уйти без сохранения, внесённые изменения будут потеряны.
        </p>
        <fieldset disabled={saving} className="mt-6 flex flex-col gap-2 text-sm font-bold sm:flex-row sm:justify-end disabled:opacity-70">
          <button type="button" className="rounded-xl border px-3 py-3 hover:bg-slate-50" onClick={() => dialog.close()}>Остаться</button>
          <button type="button" className="rounded-xl px-3 py-3 text-rose-700 hover:bg-rose-50" onClick={() => dialog.close("leave")}>Уйти без сохранения</button>
          <button type="button" className="rounded-xl bg-emerald-700 px-4 py-3 text-white hover:bg-emerald-800" onClick={persist}>
            {saving ? "Сохраняем…" : "Сохранить"}
          </button>
        </fieldset>
      </div>
    );
    render();
  });
}
