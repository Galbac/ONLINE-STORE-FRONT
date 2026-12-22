"use client";

import { Suspense, type ReactNode } from "react";

export const QueryResults = ({ children }: { children: ReactNode }) => {
  return <Suspense fallback={null}>{children}</Suspense>;
};
