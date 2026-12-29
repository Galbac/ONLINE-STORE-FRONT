"use client";

import { useEffect, useRef, useState } from "react";
import { legalDocumentApi, type LegalDocument } from "@/entities/legal-document";
import { isApiErrorStatus } from "@/shared/api";
import { useLiveReload } from "@/shared/lib/hooks/useLiveReload";
import type { LegalDocumentConfig } from "../types";
import { LegalDocLayout } from "./LegalDocLayout";

interface Props {
  config: LegalDocumentConfig;
  initial: LegalDocument | null;
}

export function LiveLegalDocument({ config, initial }: Props) {
  const [doc, setDoc] = useState(initial);
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    setDoc(initial);
    setFailed(false);
    return () => pending.current?.abort();
  }, [initial, config.slug]);

  const update = async () => {
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    try {
      const data = await legalDocumentApi.getPublic(config.slug, request.signal);
      if (!request.signal.aborted) {
        setDoc(data);
        setFailed(false);
      }
    } catch (error) {
      if (request.signal.aborted) return;
      if (isApiErrorStatus(error, 404)) {
        setDoc(null);
        setFailed(false);
      } else {
        setFailed(true);
      }
    }
  };
  useLiveReload("settings", update);

  if (failed) {
    return (
      <div className="py-8 text-center" role="alert">
        <p>Не удалось обновить документ.</p>
        <button className="mt-3 font-semibold text-emerald-700" type="button" onClick={update}>Повторить</button>
      </div>
    );
  }
  if (!doc?.content_html?.trim() || !doc.is_active) {
    return <LegalDocLayout document={{ ...config, effectiveDate: "", revisionIsoDate: "", description: "" }}
      contentHtml="<p>Текст документа пока не опубликован.</p>" />;
  }
  const updatedAt = doc.updated_date ? new Date(doc.updated_date) : null;
  return <LegalDocLayout document={{
    ...config,
    description: doc.description ?? "",
    revisionIsoDate: updatedAt ? new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(updatedAt) : config.revisionIsoDate,
    effectiveDate: updatedAt
      ? updatedAt.toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", year: "numeric" })
      : config.effectiveDate,
  }} contentHtml={doc.content_html} />;
}
