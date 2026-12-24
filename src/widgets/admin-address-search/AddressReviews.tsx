import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmAddressPoint, addressLine, type Suggestion } from "@/features/address-search";
import { getAdminErrorMessage } from "@/shared/api";
import { getReviews, verifyPoint, type Review } from "./api";
import { button, heading, hint, panel } from "./presentation";

export function AddressReviews() {
  const [verified, setVerified] = useState(false);
  const [offset, setOffset] = useState(0);
  const [version, setVersion] = useState(0);
  const [rows, setRows] = useState<Review[] | null>(null);
  const [selected, setSelected] = useState<Review | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    setRows(null);
    setError("");
    void getReviews(verified, offset).then(list => {
      if (live) setRows(list);
    }).catch(reason => {
      if (live) setError(getAdminErrorMessage(reason, "Не удалось загрузить адреса"));
    });
    return () => { live = false; };
  }, [verified, offset, version]);

  const save = async (point: Suggestion) => {
    if (!selected || saving) return;
    setSaving(true);
    setSelected(null);
    try {
      await verifyPoint(selected, point);
      setVersion(value => value + 1);
    } catch (reason) {
      setError(getAdminErrorMessage(reason, "Не удалось подтвердить точку"));
    } finally {
      setSaving(false);
    }
  };

  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className={heading}>Проблемные адреса</h2>
      <button type="button" className="text-sm font-semibold text-accent-primary"
        onClick={() => setVersion(value => value + 1)}>Обновить</button>
    </div>
    <p className={hint}>Проверьте дом или подъезд на карте. Подтверждённая точка станет доступна всем покупателям.</p>
    <div className="my-4 flex flex-wrap gap-2">
      {["На проверке", "Подтверждены"].map((label, i) =>
        <button type="button" key={label} aria-pressed={verified === !!i}
          className="rounded-xl bg-bg-secondary px-3 py-2 text-sm font-semibold aria-pressed:bg-accent-light aria-pressed:text-accent-primary"
          onClick={() => { setVerified(!!i); setOffset(0); }}>{label}</button>)}
    </div>
    {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
    {!error && !rows && <p className={hint}>Загружаем адреса…</p>}
    {rows?.length === 0 && <p className={hint}>Список пуст</p>}
    {rows?.slice(0, 20).map(row => <div key={row.id}
      className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-4">
      <div className="min-w-0 break-words">
        <p className="font-semibold">{row.city}, {addressLine(row)}{row.entrance && ", подъезд " + row.entrance}</p>
        <p className={hint}>{row.reason}</p>
        <p className="mt-1 text-xs text-text-secondary">Обращений · {row.attempts}　Доставок · {row.deliveries}</p>
      </div>
      <button className={button} type="button" disabled={saving} onClick={() => setSelected({
        ...row, map_center: row.latitude != null && row.longitude != null ? [row.latitude, row.longitude] : null,
        warning: row.reason + (row.entrance ? ". Подъезд " + row.entrance : ""),
      })}>{row.verified ? "Исправить точку" : "Проверить на карте"}</button>
    </div>)}
    <div className="flex justify-between gap-4 text-sm font-medium text-accent-primary">
      {offset > 0 && <button type="button" onClick={() => setOffset(offset - 20)}>Назад</button>}
      {rows && rows.length > 20 && <button type="button" onClick={() => setOffset(offset + 20)}>Дальше</button>}
    </div>
    {selected && createPortal(<ConfirmAddressPoint item={selected} onCancel={() => setSelected(null)}
      onConfirm={save} />, document.body)}
  </section>;
}
