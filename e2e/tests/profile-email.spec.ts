import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("Смена почты требует отдельного подтверждения и сохраняет черновик", async ({ page, context, baseURL }, info) => {
  const origin = new URL(baseURL!).origin;
  if (!/^http:\/\/(localhost|127\.0\.0\.1):3000$/.test(origin)) throw new Error("Только локальная проверка");
  const token = "test." + Buffer.from(JSON.stringify({ sub: "1", exp: Math.ceil(Date.now() / 1000) + 300 })).toString("base64url") + ".test";
  await context.addInitScript(() => {
    localStorage.setItem("pobeda_cookie_consent", "accepted");
    localStorage.setItem("pwa_dismissed", String(Date.now()));
  });
  await context.addCookies([{ name: "access_token", value: token, url: origin }]);
  const user = { id: 1, name: "Анна", phone: "+79990000000", email: "old@example.com", is_email_verified: true,
    is_phone_verified: true, role: "customer", is_active: true, created_at: "2026-01-01T00:00:00Z" };
  const patches: unknown[] = [];
  let starts = 0;
  await page.route("**/*", route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/profile") return route.fulfill({ json: { stats: { orders_count: 0, addresses_count: 0 }, recent_orders: [] } });
    if (url.pathname === "/api/users/me") {
      if (req.method() === "PATCH") {
        patches.push(req.postDataJSON());
        if (patches.length === 1) return route.fulfill({ status: 400, json: { detail: "Неверный код" } });
        return route.fulfill({ json: { ...user, email: "new@example.com" } });
      }
      return route.fulfill({ json: user });
    }
    if (url.pathname === "/api/auth/profile-email-start") {
      expect(req.headers().authorization).toBe("Bearer " + token);
      expect(req.postDataJSON()).toEqual({ email: "new@example.com", channel: "website" });
      starts++;
      return route.fulfill({ json: { challenge_id: "test" + starts, expires_in: 300, resend_after_seconds: 2 } });
    }
    if (url.pathname.startsWith("/api/") || req.method() !== "GET") return route.abort();
    return route.continue();
  });
  await page.goto("/profile");
  await page.getByRole("button", { name: "Изменить данные" }).click({ timeout: 10000 });
  await page.locator("#profile-email").fill("new@example.com");
  const save = page.getByRole("button", { name: "Сохранить", exact: true });
  await save.click();
  const dialog = page.getByRole("dialog", { name: "Проверьте почту" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("new@example.com")).toBeVisible();
  expect(patches).toHaveLength(0);
  await dialog.getByText("Изменить адрес").click();
  await expect(page.locator("#profile-email")).toHaveValue("new@example.com");
  await save.click();
  const input = dialog.getByLabel("Код из письма");
  await input.fill("123a");
  await expect(input).toHaveValue("123");
  const confirm = dialog.getByRole("button", { name: "Подтвердить", exact: true });
  await expect(confirm).toBeDisabled();
  expect(starts).toBe(1);
  await page.screenshot({ path: info.outputPath("email.png") });
  await input.fill("0123456789");
  await expect(input).toHaveValue("012345");
  await confirm.click();
  await expect(dialog.getByText("Неверный код")).toBeVisible();
  await dialog.getByRole("button", { name: "Отправить код ещё раз" }).click({ timeout: 5000 });
  await expect(input).toHaveValue("");
  await input.fill("123456");
  await confirm.click();
  await expect(dialog).toHaveCount(0);
  expect(patches).toEqual([
    { email: "new@example.com", email_confirmation: { challenge_id: "test1", code: "012345" } },
    { email: "new@example.com", email_confirmation: { challenge_id: "test2", code: "123456" } },
  ]);
  await expect(page.getByText("Почта подтверждена")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Подтвердить почту" })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("verified-profile.png") });
});
