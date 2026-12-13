import type { ReactNode } from "react";

export const AdminTableCell = ({ children, label, className = "" }: { children: ReactNode; label?: string; className?: string }) => {
  return (
    <td className={`text-sm min-w-0 [overflow-wrap:anywhere] @5xl:px-3 @5xl:py-4 ${className}`}>
      {label && <span aria-hidden className="text-text-secondary mb-1 block text-xs @5xl:hidden">{label}</span>}
      {children}
    </td>
  );
};
