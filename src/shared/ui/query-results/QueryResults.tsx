"use client";

import { Suspense, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";

export const QueryResults = ({ children }: { children: ReactNode }) => {
  const params = useSearchParams();
  // React can retain the previous server-rendered list when only the query changes.
  return (
    <Suspense
      key={params.toString()}
      fallback={
        <div role="status" className="grid min-h-[50dvh] place-items-center text-sm text-slate-600">
          Загружаем данные…
        </div>
      }
    >
      {children}
    </Suspense>
  );
};
