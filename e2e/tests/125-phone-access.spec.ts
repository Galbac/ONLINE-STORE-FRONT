import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

const phone = '+79991234567';
const button = (page: Page, name: string) => page.locator('main form').getByRole('button', { name, exact: true });

async function prepare(page: Page, standalone: boolean, enabled = ['sms', 'call']) {
  if (standalone) {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  }
  const policy = {
    registration: ['email', ...enabled],
    login: ['phone_password', 'email_password', 'email', ...enabled],
    recovery: ['email'],
    required_fields: ['name', 'surname', 'city'],
  };
  await page.route('**/api/settings?*', async route => {
    const response = await route.fetch();
    const settings = await response.json();
    settings.customer_auth[standalone ? 'app' : 'website'] = policy;
    await route.fulfill({ response, json: settings });
  });
  const starts: Record<string, unknown>[] = [];
  await page.route('**/api/auth/access-start', async route => {
    const data = route.request().postDataJSON();
    starts.push(data);
    await route.fulfill({ json: {
      challenge_id: 'test-challenge', expires_in: 300, resend_after_seconds: 60,
      call_phone: data.method === 'call' ? '+78005550000' : null,
    } });
  });
  await page.route(url => url.pathname === '/access-test-done', route => route.fulfill({ contentType: 'text/html', body: 'OK' }));
  return starts;
}

for (const standalone of [false, true]) {
  const channel = standalone ? 'app' : 'website';
  test(channel + ' · SMS enters an existing account without a registration form', async ({ page, consoleErrors }, info) => {
    const starts = await prepare(page, standalone);
    const confirmations: unknown[] = [];
    await page.route('**/api/session/access-confirm', async route => {
      confirmations.push(route.request().postDataJSON());
      await route.fulfill({ json: { access_token: 'existing-test-session', refresh_token: '' } });
    });
    await page.goto('/login?next=/access-test-done');
    if (standalone) await page.getByRole('button', { name: 'Настроить позже' }).click();
    const form = page.locator('main form');
    await expect(button(page, 'Получить код по СМС')).toBeVisible();
    await expect(button(page, 'Подтвердить звонком')).toBeVisible();
    await expect(form.getByRole('checkbox')).toHaveCount(0);
    await expect(form.getByRole('combobox')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('login.png') });
    const input = form.getByLabel('Номер телефона');
    await input.fill('8999');
    await button(page, 'Получить код по СМС').click();
    await expect(form.getByRole('alert')).toContainText('полный номер');
    expect(starts).toHaveLength(0);
    await input.fill('89991234567');
    await button(page, 'Телефон и пароль').click();
    await expect(form.getByLabel('Пароль', { exact: true })).toBeVisible();
    await button(page, 'По номеру телефона').click();
    await expect(input).toHaveValue('+7 (999) 123-45-67');
    await button(page, 'Получить код по СМС').click();
    await expect(form.getByLabel('Код подтверждения')).toBeVisible();
    expect(starts).toEqual([{ channel, purpose: 'access', login: phone, method: 'sms' }]);
    await form.getByLabel('Код подтверждения').fill('012345');
    await button(page, 'Продолжить').click();
    await page.waitForURL(url => url.pathname === '/access-test-done');
    expect(confirmations).toEqual([{ challenge_id: 'test-challenge', code: '012345' }]);
    expect(await page.evaluate(() => localStorage.getItem('access_token'))).toBe('existing-test-session');
    expect(consoleErrors.errors).toEqual([]);
  });

  test(channel + ' · call opens registration once and asks for consent only for the new profile', async ({ page, consoleErrors }, info) => {
    const starts = await prepare(page, standalone);
    const checks: unknown[] = [];
    const submissions: unknown[] = [];
    await page.route('**/api/session/access-confirm', async route => {
      checks.push(route.request().postDataJSON());
      await route.fulfill({ json: checks.length === 1 ? { step: 'pending' } : { step: 'register', ticket: 'ticket' } });
    });
    await page.route('**/api/session/access-complete', async route => {
      submissions.push(route.request().postDataJSON());
      await route.fulfill({ json: { access_token: 'new-test-session', refresh_token: '' } });
    });
    await page.route('**/api/delivery/pickup-points?*', route => route.fulfill({ json: {
      items: [{ id: 21, city: 'Кизляр', is_active: true, name: 'Тестовый магазин', address: 'Тестовая, 1' }], total: 1,
    } }));
    await page.goto('/login?next=/access-test-done');
    if (standalone) await page.getByRole('button', { name: 'Настроить позже' }).click();
    const form = page.locator('main form');
    await form.getByLabel('Номер телефона').fill(phone);
    await page.clock.install();
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true, value: { writeText: async (number: string) => { document.body.dataset.copied = number; } },
      });
    });
    await button(page, 'Подтвердить звонком').click();
    await expect(form.locator('a[href="tel:+78005550000"]')).toBeVisible();
    expect(starts).toEqual([{ channel, purpose: 'access', login: phone, method: 'call' }]);
    await expect(form.getByText('+7 800 555-00-00', { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('call.png') });
    await button(page, 'Скопировать номер').click();
    await expect(form.getByText('Номер скопирован')).toBeVisible();
    await expect(page.locator('body')).toHaveAttribute('data-copied', '+78005550000');
    await expect.poll(() => checks.length, { timeout: 8000 }).toBe(1);
    await expect(form.getByRole('alert')).toHaveCount(0);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.fastForward(6000);
    expect(checks).toHaveLength(1);
    await page.evaluate(() => {
      Reflect.deleteProperty(document, 'hidden');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(form.getByText('Как к вам обращаться?')).toBeVisible();
    expect(checks).toEqual([{ challenge_id: 'test-challenge' }, { challenge_id: 'test-challenge' }]);
    await form.getByLabel('Имя', { exact: true }).fill('Иван');
    await form.getByLabel('Фамилия', { exact: true }).fill('Иванов');
    await button(page, 'Продолжить').click();
    await expect(form.getByRole('alert')).toContainText('согласие');
    expect(submissions).toHaveLength(0);
    await form.getByRole('checkbox', { name: /Даю/ }).check();
    await button(page, 'Продолжить').click();
    await expect(form.getByText('Дата рождения')).toBeVisible();
    await button(page, 'Продолжить').click();
    await button(page, 'Кизляр').click();
    await form.getByRole('button', { name: /Тестовый магазин/ }).click();
    await page.waitForURL(url => url.pathname === '/access-test-done');
    expect(starts).toHaveLength(1);
    expect(submissions).toEqual([{ ticket: 'ticket', name: 'Иван', surname: 'Иванов', pickup_point_id: 21, agreed_to_privacy: true, marketing_consent: false }]);
    expect(await page.evaluate(() => localStorage.getItem('access_token'))).toBe('new-test-session');
    expect(consoleErrors.errors).toEqual([]);
  });
}

test('disabled SMS stays hidden and expired call returns to the saved number', async ({ page }) => {
  const starts = await prepare(page, false, ['call']);
  await page.route('**/api/session/access-confirm', route => route.fulfill({ status: 410, json: { detail: 'Срок подтверждения истёк' } }));
  await page.goto('/register');
  const input = page.locator('main form').getByLabel('Номер телефона');
  await input.fill(phone);
  await expect(button(page, 'Получить код по СМС')).toHaveCount(0);
  await button(page, 'Подтвердить звонком').click();
  await button(page, 'Проверить звонок').click();
  await expect(input).toHaveValue('+7 (999) 123-45-67');
  await expect(page.locator('main form').getByRole('alert')).toBeVisible();
  expect(starts).toEqual([{ channel: 'website', purpose: 'access', login: phone, method: 'call' }]);
});

test('email and passwords remain available when both phone challenges are off', async ({ page }) => {
  const starts = await prepare(page, false, []);
  await page.goto('/login');
  const form = page.locator('main form');
  await expect(form.getByLabel('Номер телефона')).toBeVisible();
  await expect(button(page, 'Получить код по СМС')).toHaveCount(0);
  await expect(button(page, 'Подтвердить звонком')).toHaveCount(0);
  await button(page, 'Почта и пароль').click();
  await form.getByLabel('Электронная почта').fill('reader@example.com');
  await button(page, 'Код на почту').click();
  await expect(form.getByLabel('Пароль', { exact: true })).toHaveCount(0);
  await button(page, 'Получить код').click();
  await expect(form.getByLabel('Код подтверждения')).toBeVisible();
  expect(starts).toEqual([{ channel: 'website', purpose: 'access', login: 'reader@example.com', method: 'email' }]);
});
