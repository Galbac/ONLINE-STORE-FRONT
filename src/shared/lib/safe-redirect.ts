export const getSafeInternalPath = (value: string | null, fallback: string): string => {
  if (!value?.startsWith("/")) return fallback;
  try {
    const target = new URL(value, "https://navigation.invalid");
    if (target.origin !== "https://navigation.invalid") return fallback;
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return fallback;
  }
};
