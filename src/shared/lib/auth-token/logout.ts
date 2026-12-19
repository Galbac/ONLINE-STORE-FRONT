const logoutKeys = {
  admin: "grocery-admin-logout",
  customer: "grocery-customer-logout",
};

type SessionArea = keyof typeof logoutKeys;

export const notifyLogout = (area: SessionArea): void => {
  try {
    window.localStorage.setItem(logoutKeys[area], String(Date.now()));
  } catch {
    // A storage quota error must not prevent logout in the current tab.
  }
};

const readVersion = (area: SessionArea) => {
  try {
    return window.localStorage.getItem(logoutKeys[area]);
  } catch {
    return null;
  }
};

export const watchLogout = (): (() => void) => {
  const seen = {
    admin: readVersion("admin"),
    customer: readVersion("customer"),
  };
  const check = (area: SessionArea) => {
    const version = readVersion(area);
    if (!version || version === seen[area]) return;
    seen[area] = version;
    const prefix = area === "admin" ? "admin_" : "";
    try {
      window.sessionStorage.removeItem(prefix + "access_token");
      window.sessionStorage.removeItem(prefix + "refresh_token");
    } catch {
      // The other tab may have logged out while this tab lost storage access.
    }

    const path = window.location.pathname;
    const inAdmin = path === "/admin" || path.startsWith("/admin/");
    if (inAdmin === (area === "admin") && path !== "/login" && path !== "/admin/login") {
      window.location.reload();
    }
  };
  const onStorage = ({ key }: StorageEvent) => {
    if (key === logoutKeys.admin) check("admin");
    if (key === logoutKeys.customer) check("customer");
  };
  const onPageShow = (event: PageTransitionEvent) => {
    if (!event.persisted) return;
    check("admin");
    check("customer");
  };

  window.addEventListener("storage", onStorage);
  window.addEventListener("pageshow", onPageShow);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("pageshow", onPageShow);
  };
};
