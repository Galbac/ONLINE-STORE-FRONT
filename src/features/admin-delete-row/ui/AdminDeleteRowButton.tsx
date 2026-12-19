"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { adminStaffApi } from "@/entities/admin-staff";
import { adminProductApi } from "@/entities/admin-product";
import { getAdminErrorMessage, getStoredAdminAccessToken } from "@/shared/api";
import { confirmAction } from "@/shared/ui/action-dialog";

export function AdminDeleteRowButton({ entity, id, name, lastOnPage }: {
  entity: "staff" | "product";
  id: number;
  name: string;
  lastOnPage: boolean;
}) {
  const router = useRouter();
  const label = entity === "staff" ? "сотрудника" : "товар";
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");

  async function remove() {
    if (!await confirmAction(`Удалить ${label} «${name}»?`)) return;
    setError("");
    startTransition(async () => {
      try {
        const token = getStoredAdminAccessToken();
        if (entity === "staff") await adminStaffApi.delete(id, token);
        else await adminProductApi.deleteById(id, token);
        if (lastOnPage) {
          const url = new URL(window.location.href);
          url.searchParams.set("page", String(Number(url.searchParams.get("page")) - 1));
          router.replace(url.pathname + url.search, { scroll: false });
        } else {
          router.refresh();
        }
      } catch (err) {
        setError(getAdminErrorMessage(err, `Не удалось удалить ${label}.`));
      }
    });
  }

  return (
    <div>
      <button type="button" disabled={pending} onClick={remove} aria-label={`Удалить ${label} ${name}`}
        className="border-border text-error inline-flex size-11 items-center justify-center rounded-lg border transition hover:bg-red-50 disabled:opacity-50 @5xl:size-9">
        <Trash2 size={17} />
      </button>
      {error && <p role="alert" className="mt-1 max-w-48 text-xs text-error">{error}</p>}
    </div>
  );
}
