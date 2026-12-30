"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Layers, Package, Search, X } from "lucide-react";
import { adminCategoryApi } from "@/entities/admin-category";
import { adminProductApi } from "@/entities/admin-product";
import { toPriceFormat } from "@/shared/lib/format";
import { Thumbnail } from "@/shared/ui/thumbnail/Thumbnail";

export type OfferItem = { id: number; name: string };
type Choice = OfferItem & { photo: string | null | undefined; meta: string };
type TargetsProps = {
  name: "product_ids" | "category_ids";
  selected: OfferItem[];
  onChange: (items: OfferItem[]) => void;
};

async function search(name: TargetsProps["name"], query: string, page: number, signal: AbortSignal) {
  const params = { page: String(page), limit: "16", ...(query ? { q: query } : {}) };
  if (name === "category_ids") {
    const data = await adminCategoryApi.getList({ ...params, include_deleted: "false" }, undefined, signal);
    return {
      pages: data.pages,
      items: data.items.map(c => ({
        id: c.id, name: c.name, photo: c.image_url,
        meta: [c.slug, !c.is_active && "Скрыта"].filter(Boolean).join(" · "),
      })),
    };
  }
  const data = await adminProductApi.getList(params, undefined, signal);
  return {
    pages: data.pages,
    items: data.items.map(p => ({
      id: p.id, name: p.name, photo: p.preview_image_url,
      meta: [p.sku ?? `№ ${p.id}`, toPriceFormat(p.price) + " / " + p.unit,
        !p.is_active ? "Скрыт" : !p.is_available && "Продажи выключены"].filter(Boolean).join(" · "),
    })),
  };
}

function Picker({ name, selected, onChange, close }: TargetsProps & { close: () => void }) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState(() => new Map(selected.map(item => [item.id, item])));
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [results, setResults] = useState<Choice[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const products = name === "product_ids";
  const Icon = products ? Package : Layers;
  const label = products ? "Название, артикул или штрихкод" : "Название категории";

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    if (window.matchMedia("(pointer: fine)").matches) {
      element.querySelector<HTMLInputElement>("input[type=search]")?.focus();
    }
    return () => element.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const data = await search(name, query.trim(), page, signal);
        if (signal.aborted) return;
        setMore(page < data.pages);
        setResults(prev => page === 1 ? data.items :
          Array.from(new Map([...prev, ...data.items].map(item => [item.id, item])).values()));
      } catch {
        if (!signal.aborted) setFailed(true);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }, page === 1 && query ? 250 : 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [name, query, page, retry]);

  function toggle(item: OfferItem) {
    const next = new Map(draft);
    if (next.has(item.id)) next.delete(item.id);
    else next.set(item.id, item);
    setDraft(next);
  }

  return (
    <dialog className="offer-chooser fixed inset-0 mx-auto mt-auto mb-0 h-[min(88dvh,44rem)] max-h-none w-full max-w-xl overflow-hidden rounded-t-3xl bg-bg-primary text-text-primary shadow-xl backdrop:bg-black/45 sm:my-auto sm:rounded-3xl"
      aria-labelledby={title} ref={dialog} onCancel={e => { e.preventDefault(); close(); }}
      onKeyDown={e => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
      onChange={e => e.stopPropagation()} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div className="flex h-full flex-col">
        <header className="flex items-center gap-2 px-5 py-3 text-white">
          <h2 id={title} className="flex-1 text-xl font-extrabold">{products ? "Товары" : "Категории"}</h2>
          <button type="button" className="min-h-11 rounded-xl px-2 font-semibold disabled:opacity-60"
            disabled={draft.size === 0} onClick={() => setDraft(new Map())}>Сбросить</button>
          <button type="button" aria-label="Закрыть без сохранения" className="grid size-11 place-items-center rounded-full bg-white/15"
            onClick={close}><X size={21} /></button>
        </header>
        <label className="mx-4 my-3 flex min-h-12 items-center gap-2 rounded-2xl bg-bg-secondary px-3">
          <Search size={20} className="text-text-muted" />
          <input type="search" aria-label={label} placeholder={products ? "Товар, артикул, штрихкод" : label} maxLength={100} value={query}
            className="min-h-11 min-w-0 flex-1 rounded-lg bg-transparent px-1 text-base"
            onChange={e => {
              setQuery(e.currentTarget.value); setPage(1); setLoading(true); setFailed(false);
              setResults([]); list.current?.scrollTo(0, 0);
            }} />
        </label>
        <div ref={list} aria-busy={loading} className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-3">
          {results.map(item => {
            const checked = draft.has(item.id);
            return (
              <label key={item.id} className="flex min-h-16 cursor-pointer items-center gap-3 rounded-2xl px-3 py-2 hover:bg-bg-hover has-checked:bg-accent-light">
                <span className="bg-bg-primary grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl">
                  <Thumbnail src={item.photo} size={48} fit="contain"><Icon size={22} className="text-text-muted" /></Thumbnail>
                </span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="block text-sm font-bold">{item.name}</span>
                  <span className="text-text-secondary mt-1 block text-xs">{item.meta}</span>
                </span>
                <input type="checkbox" value={item.id} className="accent-accent-primary size-5 shrink-0"
                  checked={checked} onChange={() => toggle(item)} />
              </label>
            );
          })}
          {loading ? <p role="status" className="p-4 text-center">Ищем…</p> : failed ? (
            <div role="alert" className="py-4 text-center">
              <p>Не удалось загрузить список.</p>
              <button type="button" className="text-accent-primary min-h-11 font-bold"
                onClick={() => { setFailed(false); setLoading(true); setRetry(n => n + 1); }}>Повторить</button>
            </div>
          ) : results.length === 0 ? (
            <p role="status" className="text-text-secondary px-4 py-8 text-center">Ничего не найдено</p>
          ) : more && (
            <button type="button" className="text-accent-primary min-h-12 w-full rounded-xl text-sm font-bold hover:bg-bg-hover"
              onClick={() => { setLoading(true); setPage(p => p + 1); }}>Показать ещё</button>
          )}
        </div>
        <div className="border-border border-t p-4 pb-[max(1rem,var(--sab,0px))]">
          <button type="button" className="bg-accent-primary hover:bg-accent-hover flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl font-bold text-white"
            onClick={() => onChange(Array.from(draft.values()))}>
            <Check size={19} /> Готово · {draft.size}
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function OfferTargets({ name, selected, onChange }: TargetsProps) {
  const [open, setOpen] = useState(false);
  const products = name === "product_ids";
  const Icon = products ? Package : Layers;
  const ordered = [...selected].sort((a, b) => a.id - b.id);
  return (
    <div className="space-y-3">
      <button type="button" aria-haspopup="dialog" data-offer-target={name}
        className="text-accent-primary border-border hover:bg-bg-hover flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border px-3 py-2 text-sm font-bold"
        onClick={() => setOpen(true)}>
        <Icon size={19} /> {products ? "Выбрать товары" : "Выбрать категории"}
        {selected.length > 0 && <span className="bg-bg-secondary rounded-full px-2 py-0.5">{selected.length}</span>}
      </button>
      {selected.length > 0 && (
        <div className="flex max-h-56 flex-wrap gap-2 overflow-auto">
          {ordered.map(item => (
            <button key={item.id} type="button" aria-label={`Убрать ${item.name}`}
              className="flex min-h-11 max-w-full items-center gap-2 rounded-xl bg-accent-light px-3 py-2 text-left text-sm font-semibold text-accent-hover"
              onClick={() => onChange(selected.filter(s => s.id !== item.id))}>
              <span className="min-w-0 [overflow-wrap:anywhere]">{item.name}</span><X size={16} className="shrink-0" />
            </button>
          ))}
        </div>
      )}
      {ordered.map(item => (
        <input key={item.id} type="hidden" name={name} value={item.id} />
      ))}
      {open && createPortal(
        <Picker name={name} selected={selected} close={() => setOpen(false)}
          onChange={items => { setOpen(false); onChange(items); }} />,
        document.body,
      )}
    </div>
  );
}
