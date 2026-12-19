"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { adminPromoCodeApi } from "@/entities/admin-promo-code";
import { getAdminErrorMessage } from "@/shared/api";
import { confirmAction } from "@/shared/ui/action-dialog";

export function DeletePromoButton({id, code}: {id: number; code: string}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return <button type="button" disabled={busy} aria-label={`Удалить промокод ${code}`}
    className="ml-1 inline-flex size-9 items-center justify-center rounded-lg border text-rose-700 hover:bg-rose-50"
    onClick={async () => {
      if (!await confirmAction(`Удалить промокод «${code}»? Действие нельзя отменить.`)) return;
      setBusy(true);
      try {
        await adminPromoCodeApi.delete(id);
        toast.success("Промокод удалён");
        router.refresh();
      } catch (error) {
        setBusy(false);
        toast.error(getAdminErrorMessage(error, "Не удалось удалить промокод"));
      }
    }}><Trash2 size={17} /></button>;
}
