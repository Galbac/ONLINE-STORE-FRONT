import { type NextRequest, NextResponse } from "next/server";
import { isAccessTokenValid } from "@/shared/lib/auth-token";
import { isMobileUserAgent } from "@/shared/lib/device/isMobileUserAgent";

const protectedPathPrefixes = ["/profile", "/cart", "/checkout"] as const;
const protectedAdminPathPrefix = "/admin";
const adminLoginPath = "/admin/login";
const guestAccessiblePaths = [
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
] as const;

const isGuestAccessiblePath = (pathname: string): boolean => {
  return guestAccessiblePaths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
};

export const middleware = (request: NextRequest) => {
  const requestUrl = request.nextUrl.clone();
  const requestHost = request.headers.get("host");
  if (requestHost) {
    try {
      const authority = new URL(`${requestUrl.protocol}//${requestHost}`);
      if (authority.username || authority.password || authority.pathname !== "/" || authority.search || authority.hash) {
        return NextResponse.json({ detail: "Неверный заголовок Host" }, { status: 400 });
      }
      requestUrl.hostname = authority.hostname;
      requestUrl.port = authority.port;
    } catch {
      return NextResponse.json({ detail: "Неверный заголовок Host" }, { status: 400 });
    }
  }
  const { pathname } = requestUrl;

  if (pathname === "/api/admin/products/export" || pathname === "/api/admin/orders/export") {
    const token = request.cookies.get("admin_access_token")?.value;
    const headers = new Headers(request.headers);
    if (token && !headers.has("authorization")) headers.set("authorization", `Bearer ${token}`);
    return NextResponse.next({ request: { headers } });
  }

  const isProtectedPath = protectedPathPrefixes.some((prefix) => {
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
  });
  const isProtectedAdminPath =
    (pathname === protectedAdminPathPrefix ||
      pathname.startsWith(`${protectedAdminPathPrefix}/`)) &&
    pathname !== adminLoginPath;

  if (isProtectedAdminPath) {
    const adminAccessToken = request.cookies.get("admin_access_token")?.value;

    if (adminAccessToken && isAccessTokenValid(adminAccessToken)) {
      return NextResponse.next();
    }

    const adminLoginUrl = new URL(requestUrl.toString());
    adminLoginUrl.pathname = adminLoginPath;
    adminLoginUrl.search = "";
    adminLoginUrl.searchParams.set("next", `${pathname}${requestUrl.search}`);

    const response = NextResponse.redirect(adminLoginUrl);
    response.cookies.delete("admin_access_token");

    return response;
  }

  const accessToken = request.cookies.get("access_token")?.value;
  const refreshToken = request.cookies.get("refresh_token")?.value || request.cookies.get("grocery_session")?.value;
  const isMobileDevice = isMobileUserAgent(request.headers.get("user-agent") ?? "");
  const hasCustomerSession =
    Boolean(accessToken && isAccessTokenValid(accessToken)) || Boolean(refreshToken);

  if (
    isMobileDevice &&
    !pathname.startsWith(`${protectedAdminPathPrefix}/`) &&
    !isGuestAccessiblePath(pathname) &&
    !hasCustomerSession
  ) {
    const loginUrl = new URL(requestUrl.toString());
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    loginUrl.searchParams.set("next", `${pathname}${requestUrl.search}`);

    return NextResponse.redirect(loginUrl);
  }

  if (!isProtectedPath) {
    return NextResponse.next();
  }

  if (accessToken && isAccessTokenValid(accessToken)) {
    return NextResponse.next();
  }

  if (refreshToken) {
    return NextResponse.next();
  }

  const loginUrl = new URL(requestUrl.toString());
  loginUrl.pathname = "/login";
  loginUrl.search = "";
  loginUrl.searchParams.set("next", `${pathname}${requestUrl.search}`);

  const response = NextResponse.redirect(loginUrl);
  response.cookies.delete("access_token");
  response.cookies.delete("refresh_token");

  return response;
};

export const config = {
  matcher: [
    "/api/admin/products/export",
    "/api/admin/orders/export",
    "/((?!api|_next/static|_next/image|favicon.ico|icons/|.*\\.(?:svg|png|jpg|jpeg|webp|ico|js|txt|xml|webmanifest|mp3)$).*)",
  ],
};
