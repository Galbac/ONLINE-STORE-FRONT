import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  if (!/^http:\/\/(localhost|127\.0\.0\.1):3000$/.test(origin)) throw new Error("Только локальная проверка");
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || url.pathname.startsWith("/api/") || route.request().method() !== "GET") {
      return route.abort();
    }
    return route.continue();
  });
  await page.goto("/feedback");
});

test("Поддержка показывает ошибки рядом с полями и снимает их по отдельности", async ({ page }) => {
  const name = page.locator("#feedback-name");
  const email = page.locator("#feedback-email");
  await email.fill("wrong@");
  await page.getByRole("button", { name: "Отправить обращение" }).click();
  for (const field of [name, email, page.locator("#feedback-message")]) {
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveCSS("border-top-color", "rgb(220, 38, 38)");
    await expect(page.locator("#" + await field.getAttribute("aria-describedby"))).toBeVisible();
  }
  await expect(name).toBeFocused();
  await email.fill("name@example.com");
  await expect(email).toHaveAttribute("aria-invalid", "false");
  await expect(page.locator("#feedback-email-error")).toHaveCount(0);
  await expect(name).toHaveAttribute("aria-invalid", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
