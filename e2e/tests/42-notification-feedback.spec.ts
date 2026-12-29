import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page, context, baseURL }) => {
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token;
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
});

test('Telegram errors and retry results stay inside the submitted card and the viewport', async ({ page, context }) => {
  let reject = true;
  await context.route('**/api/admin/notifications/test-telegram', route => route.fulfill(reject
    ? { status: 502, json: { detail: 'Контрольная ошибка Telegram' } }
    : { json: { message: 'Контрольное подтверждение Telegram' } }));
  for (const input of ['keyboard', 'pointer']) {
    for (const width of [320, 390, 768, 1440]) {
      reject = true;
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/admin/notifications/settings');
      await page.locator('main:visible').getByText('Проверка каналов', { exact: true }).click();
      const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Тест Telegram', exact: true }) });
      await card.getByRole('textbox', { name: 'Chat ID', exact: true }).fill('audit-chat-e2e');
      const submit = card.getByRole('button', { name: 'Отправить Telegram', exact: true });
      if (input === 'keyboard') {
        await submit.focus();
        await page.keyboard.press('Enter');
      } else await submit.click();
      await expect(card.getByRole('alert')).toHaveText('Контрольная ошибка Telegram');
      await expect(card.getByRole('alert')).toBeInViewport({ ratio: 1 });
      if (input === 'keyboard') await expect(submit).toBeFocused();
      reject = false;
      if (input === 'keyboard') await page.keyboard.press('Enter');
      else await submit.click();
      await expect(card.getByRole('status')).toHaveText('Контрольное подтверждение Telegram');
      await expect(card.getByRole('status')).toBeInViewport({ ratio: 1 });
      await expect(card.getByRole('alert')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
  }
});

test('saving notification settings reports failure and retry next to the save button', async ({ page, context }) => {
  const original = await (await page.request.get('/api/admin/notifications/settings')).json();
  let reject = true;
  await context.route('**/api/admin/notifications/settings', route => {
    if (route.request().method() !== 'PATCH') return route.continue();
    return route.fulfill(reject ? { status: 503, json: { detail: 'Контрольная ошибка сохранения' } } : { json: original });
  });
  await page.goto('/admin/notifications/settings');
  const form = page.locator('main:visible form').filter({ has: page.locator('[name=email_sender_name]') });
  const submit = form.getByRole('button', { name: 'Сохранить', exact: true });
  await form.locator('[name=email_sender_name]').fill('Проверка уведомлений');
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('Контрольная ошибка сохранения');
  await expect(form.getByRole('alert')).toBeInViewport({ ratio: 1 });
  reject = false;
  const saved = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === '/api/admin/notifications/settings');
  await submit.click();
  expect((await saved).status()).toBe(200);
  await expect(submit).toBeDisabled();
  await expect(page.getByText('Настройки уведомлений сохранены.', { exact: true })).toHaveCount(0);
  await expect(form.getByRole('alert')).toHaveCount(0);
});

test('concurrent email and Telegram requests keep their own feedback when responses arrive out of order', async ({ page, context }) => {
  let release!: () => void, emailSeen!: () => void;
  let emailRequests = 0;
  const held = new Promise<void>(resolve => { release = resolve; });
  const seen = new Promise<void>(resolve => { emailSeen = resolve; });
  await context.route('**/api/admin/notifications/test-email', async route => {
    emailRequests++;
    emailSeen();
    await held;
    await route.fulfill({ json: { message: 'Подтверждение только email' } });
  });
  await context.route('**/api/admin/notifications/test-telegram', route => route.fulfill({ status: 502, json: { detail: 'Ошибка только Telegram' } }));
  await page.goto('/admin/notifications/settings');
  await page.locator('main:visible').getByText('Проверка каналов', { exact: true }).click();
  const email = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Тест email', exact: true }) });
  const telegram = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Тест Telegram', exact: true }) });
  try {
    await email.getByRole('textbox', { name: 'Получатель', exact: true }).fill('audit@example.com');
    await email.getByRole('button', { name: 'Отправить email', exact: true }).click();
    await seen;
    await expect(email.getByRole('button', { name: 'Отправить email', exact: true })).toHaveAttribute('aria-disabled', 'true');
    await email.locator('form').evaluate(form => { (form as HTMLFormElement).requestSubmit(); (form as HTMLFormElement).requestSubmit(); });
    expect(emailRequests).toBe(1);
    await telegram.getByRole('textbox', { name: 'Chat ID', exact: true }).fill('audit-chat-e2e');
    await telegram.getByRole('button', { name: 'Отправить Telegram', exact: true }).click();
    await expect(telegram.getByRole('alert')).toHaveText('Ошибка только Telegram');
    await expect(telegram.getByRole('alert')).toBeInViewport({ ratio: 1 });
    release();
    await expect(email.getByRole('status')).toHaveText('Подтверждение только email');
    await expect(telegram.getByRole('alert')).toHaveText('Ошибка только Telegram');
    await expect(telegram.getByRole('alert')).toBeInViewport({ ratio: 1 });
    await expect(email.getByRole('alert')).toHaveCount(0);
    await expect(telegram.getByRole('status')).toHaveCount(0);
    expect(emailRequests).toBe(1);
  } finally {
    release();
  }
});

test('push campaign text, audience and target are confirmed before dispatch', async ({ page, context }) => {
  const calls: Array<Record<string, unknown>> = [];
  await context.route('**/api/admin/notifications/push', route => route.fulfill({ json: {
    options: { cart_minutes: 120, prices: true, stock: true, loyalty: true, support: true, coupons: true },
    fcm: true, web: true, devices: 2, browsers: 1, customers: 1, audience: 2, pending: 0, sent: 0, failed: 0,
  } }));
  await context.route('**/api/admin/notifications/push/campaign', route => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ status: 202, json: { queued: 2, image: null } });
  });
  await page.setViewportSize({ width: 320, height: 670 });
  await page.goto('/admin/notifications/settings');
  const form = page.locator('form').filter({ hasText: 'Рассылка покупателям' });
  const title = form.getByLabel('Заголовок');
  const message = form.getByLabel('Сообщение');
  const target = form.getByRole('combobox');
  const submit = form.getByRole('button', { name: 'Отправить рассылку', exact: true });
  await expect(title).toHaveValue('');
  await expect(message).toHaveValue('');
  await expect(target).toHaveValue('message');
  await expect(submit).toBeDisabled();
  const subject = 'Дегустация в пекарне';
  const text = 'Ждём вас в пятницу к 16 часам.\nМожно прийти с детьми!';
  await title.fill("🎈".repeat(65));
  await message.fill("🎉".repeat(180));
  await expect(submit).toBeEnabled();
  await expect(title).toHaveValue("🎈".repeat(65));
  await expect(message).toHaveValue("🎉".repeat(180));
  await message.fill("🎉".repeat(181));
  await expect(submit).toBeDisabled();
  await expect(message).toHaveAttribute("aria-invalid", "true");
  await title.fill(subject);
  await message.fill(text);
  await target.selectOption('product');
  await expect(submit).toBeDisabled();
  await target.selectOption('discounts');
  await submit.click();
  const dialog = page.getByRole('dialog');
  for (const value of [subject, text, 'Получателей с согласием — 1', 'Устройств — 2', 'Скидки']) {
    await expect(dialog).toContainText(value);
  }
  await dialog.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(calls).toHaveLength(0);
  await expect(message).toHaveValue(text);
  await target.selectOption('message');
  await submit.click();
  await expect(dialog).toContainText('Текст уведомления');
  await dialog.getByRole('button', { name: 'Подтвердить', exact: true }).click();
  await expect(form.getByRole('status')).toContainText('Добавлено в очередь устройств — 2');
  expect(calls).toEqual([expect.objectContaining({
    request_id: expect.any(String), title: subject, body: text, destination: 'message', product_id: null,
  })]);
  await expect(title).toHaveValue('');
  await expect(message).toHaveValue('');
  await expect(submit).toBeDisabled();

  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 670 });
    if (width < 1024) await page.getByLabel('Открыть меню навигации').click();
    const panel = page.locator('summary[aria-label="Уведомления сотрудника"]:visible');
    await panel.click();
    const content = panel.locator('..').locator('div').first();
    await expect(content).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(content).toBeHidden();
    if (width < 1024) await page.getByLabel('Закрыть меню').click();
  }
});
