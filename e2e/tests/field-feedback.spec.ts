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
});

test("Поддержка показывает ошибки рядом с полями и снимает их по отдельности", async ({ page }) => {
  await page.goto("/feedback");
  const name = page.locator("#feedback-name");
  const email = page.locator("#feedback-email");
  const submit = page.getByRole("button", { name: "Отправить обращение" });
  await expect(submit).toBeDisabled();
  await name.fill(" ");
  await email.fill("wrong@");
  await expect(email).toHaveAttribute("aria-invalid", "false");
  await expect(email).not.toHaveCSS("border-top-color", "rgb(220, 38, 38)");
  const message = page.locator("#feedback-message");
  await message.fill("Тест");
  await message.blur();
  await expect(submit).toBeDisabled();
  for (const field of [name, email, page.locator("#feedback-message")]) {
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveCSS("border-top-color", "rgb(220, 38, 38)");
    await expect(page.locator("#" + await field.getAttribute("aria-describedby"))).toBeVisible();
  }

  await email.fill("wrong@bad");
  await expect(email).toHaveAttribute("aria-invalid", "false");
  await expect(email).not.toHaveCSS("border-top-color", "rgb(220, 38, 38)");
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await email.blur();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await email.fill("name@example.com");
  await expect(email).toHaveAttribute("aria-invalid", "false");
  await expect(page.locator("#feedback-email-error")).toHaveCount(0);
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await name.fill("Анна");
  await page.getByRole("combobox", { name: "Тема обращения" }).selectOption({ index: 1 });
  await page.locator("#feedback-agreement").check();
  await expect(submit).toBeDisabled();
  await message.fill("Тест!");
  await expect(submit).toBeEnabled();
  await page.locator("#feedback-agreement").uncheck();
  await expect(submit).toBeDisabled();
  await expect(submit).toHaveCSS("background-color", "rgb(226, 232, 240)");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Вход сотрудника недоступен с неполными данными и после очистки поля", async ({ page }) => {
  await page.goto("/admin/login");
  const login = page.locator('input[name="login"]');
  const password = page.locator('input[name="password"]');
  const submit = page.locator('form button[type="submit"]');
  await expect(submit).toBeDisabled();
  await login.fill("staff@");
  await expect(login).toHaveAttribute("aria-invalid", "false");
  await password.fill("Test-123");
  await expect(login).toHaveAttribute("aria-invalid", "true");
  await expect(submit).toBeDisabled();
  await login.fill("staff@exa");
  await expect(login).toHaveAttribute("aria-invalid", "false");
  await expect(submit).toBeDisabled();
  await login.fill("staff@example.com");
  await expect(submit).toBeEnabled();
  await password.clear();
  await expect(submit).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Покупатель должен заполнить номер, код и обязательные данные и дать согласие", async ({ page }) => {
  const policy = { registration: ["sms", "call"], login: ["sms", "call"], recovery: [], required_fields: ["name", "surname"] };
  await page.route("**/api/settings**", route => route.fulfill({ json: { customer_auth: { website: policy, app: policy } } }));
  let requests = 0;
  await page.route("**/api/auth/access-start", route => {
    requests++;
    return route.fulfill({ json: { challenge_id: "test-challenge", expires_in: 300, resend_after_seconds: 60 } });
  });
  await page.route("**/api/session/access-confirm", route => route.fulfill({ json: { step: "register", ticket: "ticket" } }));
  await page.goto("/login");
  const form = page.locator("main form");
  const phone = form.getByLabel("Номер телефона");
  const sms = form.getByRole("button", { name: "Получить код по СМС" });
  const call = form.getByRole("button", { name: "Подтвердить звонком" });
  await phone.fill("89991234");
  await expect(phone).not.toHaveCSS("border-top-color", "rgb(220, 38, 38)");
  await expect(sms).toBeDisabled();
  await expect(call).toBeDisabled();
  await phone.press("Enter");
  await form.evaluate(node => (node as HTMLFormElement).requestSubmit());
  await phone.fill("89991234567");
  await expect(call).toBeEnabled();
  await sms.click();
  const code = form.getByLabel("Код подтверждения");
  await code.fill("01234");
  const submit = form.locator('button[type="submit"]');
  await expect(submit).toBeDisabled();
  await code.fill("012345");
  await submit.click();
  expect(requests).toBe(1);
  await form.locator('[name="name"]').fill("Анна");
  const surname = form.locator('[name="surname"]');
  await surname.fill("Иванова");
  await expect(submit).toBeDisabled();
  await form.getByRole("checkbox", { name: /Даю/ }).check();
  await expect(submit).toBeEnabled();
  await surname.fill("   ");
  await expect(submit).toBeDisabled();
});
