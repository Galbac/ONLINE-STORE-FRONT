import { Check, Pencil, Trash2 } from "lucide-react";
import type { AddressResponse } from "@/entities/profile";
import { formatAddress } from "../addressBook";

interface Props {
  address: AddressResponse;
  busy: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onDefault: () => void;
  selected: boolean;
  onSelect: (() => void) | undefined;
}

export function AddressCard({
  address,
  busy,
  onEdit,
  onDelete,
  onDefault,
  selected,
  onSelect,
}: Props) {
  const details = [
    address.entrance && "Подъезд " + address.entrance,
    address.floor && "Этаж " + address.floor,
    address.intercom && "Домофон " + address.intercom,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <article
      className="rounded-2xl border border-slate-200 p-4 text-sm [overflow-wrap:anywhere] data-[active=true]:border-emerald-400 data-[active=true]:bg-emerald-50/40"
      data-active={onSelect ? selected : address.is_default}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 font-bold text-slate-900">
          {address.title || formatAddress(address)}
        </h3>
        {address.is_default && (
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
            Основной адрес
          </span>
        )}
      </div>
      {address.title && <p className="mt-1 text-slate-800">{formatAddress(address)}</p>}
      {details && <p className="mt-1 text-xs text-slate-600">{details}</p>}
      {address.comment && (
        <p className="mt-1 text-xs whitespace-pre-line text-slate-600">{address.comment}</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 border-t border-slate-200/70 text-xs font-semibold">
        <button
          type="button"
          disabled={busy}
          onClick={onEdit}
          className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 text-slate-700 hover:underline"
        >
          <Pencil size={14} /> Редактировать
        </button>
        {!address.is_default && (
          <button
            type="button"
            disabled={busy}
            onClick={onDefault}
            className="min-h-10 cursor-pointer text-emerald-700 hover:underline"
          >
            Сделать основным
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={onDelete}
          className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 text-rose-700 hover:underline"
        >
          <Trash2 size={14} /> Удалить
        </button>
      </div>
      {onSelect && (
        <button
          type="button"
          disabled={busy || selected}
          onClick={onSelect}
          className="mt-1 flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-emerald-700 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-default disabled:bg-transparent disabled:text-emerald-800"
        >
          {selected ? (
            <>
              <Check size={16} /> Выбран для заказа
            </>
          ) : (
            "Доставить сюда"
          )}
        </button>
      )}
    </article>
  );
}
