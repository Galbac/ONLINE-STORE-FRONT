"use client";

import { Suspense, type ReactNode } from "react";

export const QueryResults = ({ children }: { children: ReactNode }) => {
  return (
    <Suspense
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
