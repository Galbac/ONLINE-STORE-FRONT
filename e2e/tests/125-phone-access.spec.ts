import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

const phone = '+79991234567';
const button = (page: Page, name: string) => page.locator('main form').getByRole('button', { name, exact: true });

async function prepare(page: Page, standalone: boolean, enabled = ['sms', 'call'], phoneOnly = false, login?: string[]) {
  if (standalone) {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  }
  const policy = {
    registration: phoneOnly ? enabled : ['email', ...enabled],
    login: login ?? (phoneOnly ? enabled : ['phone_password', 'email_password', 'email', ...enabled]),
    recovery: phoneOnly ? [] : ['email'],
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
      backup_call_phone: data.method === 'call' ? '+78005550001' : null,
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
    await expect(button(page, 'Получить код по СМС')).toBeDisabled();
    await expect(button(page, 'Подтвердить звонком')).toBeDisabled();
    await input.press('Enter');
    expect(starts).toHaveLength(0);
    await input.fill('89991234567');
    await button(page, 'Другие способы входа').click();
    await expect(form.getByRole('dialog')).toBeVisible();
    await page.screenshot({path: info.outputPath('login-methods.png')});
    await button(page, 'Телефон и пароль').click();
    await expect(form.getByLabel('Пароль', { exact: true })).toBeVisible();
    await expect(form.getByText('Забыли пароль?')).toBeVisible();
    await button(page, 'Другие способы входа').click();
    await button(page, 'Звонок с вашего номера').click();
    await expect(button(page, 'Получить код по СМС')).toHaveCount(0);
    await expect(button(page, 'Подтвердить звонком')).toBeVisible();
    await button(page, 'Другие способы входа').click();
    await button(page, 'Код по СМС').click();
    await expect(button(page, 'Подтвердить звонком')).toHaveCount(0);
    expect(starts).toHaveLength(0);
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

  test(channel + ' · email registration from password form keeps address and waits for code', async ({ page }) => {
    const starts = await prepare(page, standalone);
    await page.route('**/api/session/access-confirm', async route => {
      expect(route.request().postDataJSON()).toEqual({ challenge_id: 'test-challenge', code: '012345' });
      await route.fulfill({ json: { step: 'register', ticket: 'ticket' } });
    });
    await page.goto('/login');
    if (standalone) await page.getByRole('button', { name: 'Настроить позже' }).click();
    const form = page.locator('main form');
    await button(page, 'Другие способы входа').click();
    await button(page, 'Почта и пароль').click();
    await form.getByLabel('Электронная почта').fill('reader@example.com');
    await button(page, 'Регистрация по почте').click();
    await expect(form.getByLabel('Пароль', { exact: true })).toHaveCount(0);
    await expect(form.getByLabel('Электронная почта')).toHaveValue('reader@example.com');
    expect(starts).toHaveLength(0);
    await button(page, 'Получить код').click();
    expect(starts).toEqual([{ channel, purpose: 'access', login: 'reader@example.com', method: 'email' }]);
    await form.getByLabel('Код подтверждения').fill('012345');
    await button(page, 'Продолжить').click();
    await expect(page.getByRole('heading', { name: 'Как к вам обращаться?' })).toBeVisible();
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
    await expect(form.getByText('Запасной номер')).toBeVisible();
    await expect(form.locator('a[href="tel:+78005550001"]')).toBeVisible();
    expect(starts).toEqual([{ channel, purpose: 'access', login: phone, method: 'call' }]);
    await expect(form.getByText('+7 800 555-00-00', { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('call.png') });
    await button(page, 'Скопировать номер').click();
    await expect(form.getByText('Номер скопирован')).toBeVisible();
    await expect(page.locator('body')).toHaveAttribute('data-copied', '+78005550000');
    await button(page, 'Скопировать запасной номер').click();
    await expect(page.locator('body')).toHaveAttribute('data-copied', '+78005550001');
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
    await expect(button(page, 'Продолжить')).toBeDisabled();
    await form.getByLabel('Фамилия', { exact: true }).press('Enter');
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
  await button(page, 'Другие способы входа').click();
  await button(page, 'Почта и пароль').click();
  await form.getByLabel('Электронная почта').fill('reader@example.com');
  await button(page, 'Другие способы входа').click();
  await button(page, 'Код на почту').click();
  await expect(form.getByLabel('Пароль', { exact: true })).toHaveCount(0);
  await button(page, 'Получить код').click();
  await expect(form.getByLabel('Код подтверждения')).toBeVisible();
  expect(starts).toEqual([{ channel: 'website', purpose: 'access', login: 'reader@example.com', method: 'email' }]);
});

for (const enabled of [['sms'], ['call'], ['sms', 'call']]) {
  test('only enabled phone actions at the bottom · ' + enabled.join('+'), async ({ page, consoleErrors }, info) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const standalone = enabled.length === 2;
    const starts = await prepare(page, standalone, enabled, true);
    await page.goto('/login');
    if (standalone) await page.getByRole('button', { name: 'Настроить позже' }).click();
    const form = page.locator('main form');
    await expect(form.getByLabel('Номер телефона')).toBeVisible();
    await expect(form.getByRole('heading', { name: 'Вход', exact: true })).toBeVisible();
    await expect(form.getByRole('button')).toHaveCount(enabled.length);
    await expect(button(page, 'Получить код по СМС')).toHaveCount(Number(enabled.includes('sms')));
    await expect(button(page, 'Подтвердить звонком')).toHaveCount(Number(enabled.includes('call')));
    await expect(form.getByRole('link')).toHaveCount(0);
    const last = form.getByRole('button').last();
    for (const height of [812, 540]) {
      await page.setViewportSize({ width: 375, height });
      await expect.poll(() => last.evaluate(el => window.innerHeight - el.getBoundingClientRect().bottom))
        .toBeCloseTo(24, 0);
      await page.screenshot({path: info.outputPath('phone-' + height + '.png')});
    }
    expect(starts).toHaveLength(0);
    expect(consoleErrors.errors).toEqual([]);
  });
}

for (const standalone of [false, true]) {
  test('two mixed login methods are direct buttons · standalone=' + standalone, async ({ page }) => {
    const starts = await prepare(page, standalone, ['sms'], false, ['phone_password', 'sms']);
    await page.goto('/login');
    if (standalone) await page.getByRole('button', { name: 'Настроить позже' }).click();
    const form = page.locator('main form');
    await expect(button(page, 'Получить код по СМС')).toBeVisible();
    await expect(button(page, 'Другие способы входа')).toHaveCount(0);
    await form.getByLabel('Номер телефона').fill(phone);
    await button(page, 'Телефон и пароль').click();
    await expect(form.getByLabel('Пароль', { exact: true })).toBeVisible();
    await expect(button(page, 'Другие способы входа')).toHaveCount(0);
    await button(page, 'Код по СМС').click();
    await expect(form.getByLabel('Номер телефона')).toHaveValue('+7 (999) 123-45-67');
    await expect(form.getByLabel('Пароль', { exact: true })).toHaveCount(0);
    await expect(form.getByRole('dialog')).toHaveCount(0);
    expect(starts).toHaveLength(0);
  });
}

test('legacy registration links redirect before rendering a page or forwarding a code', async ({ page, baseURL, consoleErrors }) => {
  const url = '/register/verify?code=123456&next=%2Fcart';
  const res = await page.request.get(url, { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  expect(res.headers()['referrer-policy']).toBe('no-referrer');
  expect(new URL(res.headers().location!, baseURL).href).toBe(new URL('/register', baseURL).href);
  await page.goto(url);
  await expect(page).toHaveURL(new URL('/register', baseURL).href);
  await expect(page.locator('main form').first()).toBeVisible();
  expect(consoleErrors.errors).toEqual([]);
});
