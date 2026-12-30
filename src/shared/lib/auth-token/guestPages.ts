const guestPages = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/privacy",
  "/offer",
  "/cookies",
  "/personal-data-consent",
  "/offline.html",
  "/install",
];

export const isGuestAccessiblePath = (pathname: string, mobile: boolean): boolean => {
  const matches = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  return pathname === "/feedback" || guestPages.some(matches) ||
    (!mobile && (pathname === "/" || ["/catalog", "/product", "/search"].some(matches)));
};
