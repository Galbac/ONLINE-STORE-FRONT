export const PAGE_LIMITS = [10, 50, 100] as const;
export const pageSizeOptions = PAGE_LIMITS.map((size) => ({ label: String(size), value: String(size) }));

export function toPageSize(value?: string | string[] | null): number {
  const size = Array.isArray(value) ? value[0] : value;
  return PAGE_LIMITS.find((limit) => String(limit) === size) ?? PAGE_LIMITS[0];
}
