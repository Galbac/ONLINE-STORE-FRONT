"use client";

import { useState } from "react";
import { authApi } from "@/entities/auth";
import { extractErrorMessage } from "@/shared/api";
import { getStoredAccessToken } from "@/shared/ui";
import { Code, linkClass } from "./Controls";

export function VerifyEmail({ onVerified }: { onVerified: () => void }) {
  const [id, setId] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = !busy && (!id || code.length === 6);
  async function submit() {
    if (!ready) return;
    setError("");
    setBusy(true);
    try {
      if (!id) {
        const response = await authApi.verifyEmail(getStoredAccessToken() ?? "");
        setId(response.challenge_id);
      } else {
        const response = await authApi.confirmAccess({ challenge_id: id, code });
        if ("step" in response && response.step === "verified") onVerified();
      }
    } catch (e) {
      setError(extractErrorMessage(e, "Не удалось подтвердить почту"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="space-y-2 text-sm"
      onChange={() => setError("")}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {id && (
        <>
          <p>Введите 6 цифр из письма</p>
          <Code error={error} value={code} change={setCode} />
        </>
      )}
      <button type="submit" disabled={!ready} className={linkClass}>
        {busy ? "Подождите…" : "Подтвердить почту"}
      </button>
      {id && (
        <button
          className="ml-4"
          type="button"
          disabled={busy}
          onClick={() => {
            setId("");
            setError("");
            setCode("");
          }}
        >
          Отмена
        </button>
      )}
      {!id && error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </form>
  );
}
