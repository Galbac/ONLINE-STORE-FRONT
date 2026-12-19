"use client";

import { createRoot } from "react-dom/client";

function ask(message: string, initial?: string) {
  const dialog = document.createElement("dialog");
  dialog.className = "m-auto w-[min(92vw,26rem)] rounded-2xl bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-900/45";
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
    const destructive = /удалить|отменить|вернуть/i.test(message);
    root.render(
      <form method="dialog" className="space-y-5" ref={element => {
        if (element && !dialog.open) dialog.showModal();
      }}>
        <p className="text-base font-bold">{message}</p>
        {initial !== undefined && <input aria-label="Ссылка" autoFocus defaultValue={initial} className="w-full rounded-lg border p-3" />}
        <div className="flex justify-end gap-3 text-sm font-bold">
          <button type="button" className="rounded-xl border px-4 py-2" onClick={() => dialog.close()}>Отмена</button>
          <button type="submit" value="ok" className={`rounded-xl px-4 py-2 text-white ${destructive ? "bg-rose-700" : "bg-emerald-700"}`}>
            {message.startsWith("Удалить") ? "Удалить" : "Подтвердить"}
          </button>
        </div>
      </form>
    );
  });
}

export const confirmAction = async (message: string) => (await ask(message)) !== null;
export const promptLink = (message: string, initial: string) => ask(message, initial);
