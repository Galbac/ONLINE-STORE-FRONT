import { openAdminSection } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });
let restore: Record<string, unknown> | undefined;
let headers: Record<string, string>;

test.afterEach(async ({ request }) => {
  if (restore) {
    expect((await request.patch('/api/admin/settings', { headers, data: restore })).status()).toBe(200);
    restore = undefined;
  }
});

test('general settings changes preserve credentials of both payment providers and show saved contacts publicly', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(60000);
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token;
  headers = { Authorization: `Bearer ${token}` };
  const original = await (await page.request.get('/api/admin/settings', { headers })).json();
  const fields = ['shop_name', 'phone', 'email', 'address', 'default_city', 'currency', 'delivery_enabled', 'pickup_enabled', 'online_payment_enabled', 'pay_on_delivery_enabled', 'min_order_amount', 'maintenance_mode', 'working_hours', 'schedule', 'payment_provider', 'robokassa_merchant_login', 'robokassa_password_1', 'robokassa_password_2', 'robokassa_is_test', 'yookassa_shop_id', 'yookassa_secret_key'];
  const legalFields = ['privacy_policy_url', 'user_agreement_url', 'personal_data_consent_url'];
  const forced = original.robokassa_test_forced;
  expect(typeof forced).toBe('boolean');
  const secrets = ['robokassa_password_1', 'robokassa_password_2', 'yookassa_secret_key'];
  for (const key of secrets) {
    expect(original).not.toHaveProperty(key);
    expect(original[key + '_configured'], 'This test requires empty test credentials').toBe(false);
  }
  restore = Object.fromEntries(fields.map(key => [key, secrets.includes(key) ? null : original[key]]));
  const credentials = { robokassa_merchant_login: 'audit-inactive-shop', robokassa_password_1: 'audit-inactive-password-one', robokassa_password_2: 'audit-inactive-password-two', robokassa_is_test: !forced, yookassa_shop_id: 'audit-active-shop', yookassa_secret_key: 'audit-active-key' };
  const assertCredentials = (settings: Record<string, unknown>) => {
    for (const [field, value] of Object.entries(credentials)) {
      if (secrets.includes(field)) {
        expect(settings).not.toHaveProperty(field);
        expect(settings[field + '_configured'], field).toBe(true);
        expect(JSON.stringify(settings)).not.toContain(String(value));
      } else {
        expect(settings[field], field).toBe(value);
      }
    }
  };
  const initial = await page.request.patch('/api/admin/settings', { headers, data: { ...credentials, payment_provider: 'yookassa' } });
  expect(initial.status()).toBe(200);
  assertCredentials(await initial.json());
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => { if (top === window) { sessionStorage.setItem('admin_access_token', token); localStorage.setItem('pobeda_cookie_consent', 'accepted'); } }, token);
  await page.goto('/admin/settings');
  await page.waitForLoadState('networkidle');
  await openAdminSection(page, 'Платёжный шлюз');
  await openAdminSection(page, 'Магазин и контакты');
  const form = page.locator('main:visible #store-info');
  const keyInput = form.locator('[name=yookassa_secret_key]');
  await expect(keyInput).toHaveValue('');
  await expect(keyInput).toHaveAttribute('placeholder', 'Значение сохранено');
  const html = await page.content();
  for (const field of secrets) expect(html).not.toContain(credentials[field as keyof typeof credentials]);
  await expect(form.getByText(new URL('/api/payments/webhook', baseURL).href, { exact: true })).toBeVisible();
  const minimum = form.locator('[name=min_order_amount]');
  const originalMinimum = await minimum.inputValue();
  await minimum.fill('850,99');
  await expect(minimum).toHaveValue('850.99');
  await minimum.fill(originalMinimum);
  const name = 'Settings audit ' + Date.now();
  await form.locator('[name=shop_name]').fill(name);
  await form.locator('[name=email]').fill('settings-audit@example.com');
  const saved = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === '/api/admin/settings');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  const savedResponse = await saved;
  expect(savedResponse.status()).toBe(200);
  for (const key of secrets) expect(savedResponse.request().postDataJSON()).not.toHaveProperty(key);
  assertCredentials(await savedResponse.json());
  await expect(page.locator('main:visible button[data-quick-save]')).toBeDisabled();
  await expect(form.getByText('Общие настройки сохранены.', { exact: true })).toHaveCount(0);
  for (const key of legalFields) expect(savedResponse.request().postDataJSON()).not.toHaveProperty(key);
  expect(savedResponse.request().postDataJSON()).not.toHaveProperty('robokassa_is_test');
  const current = await (await page.request.get('/api/admin/settings', { headers })).json();
  assertCredentials(current);
  expect(current.privacy_policy_url).toBe('/privacy');
  expect(current.shop_name).toBe(name);
  expect(current.email).toBe('settings-audit@example.com');
  await page.reload();
  await openAdminSection(page, 'Платёжный шлюз');
  await expect(form.locator('[name=shop_name]')).toHaveValue(name);
  await form.locator('[name=payment_provider]').selectOption('robokassa');
  await expect(form.locator('[name=robokassa_merchant_login]')).toHaveValue(credentials.robokassa_merchant_login);
  const mode = form.locator('[name=robokassa_is_test]');
  await expect(mode).toHaveValue('true');
  await expect(form.getByText('Сохранено в настройках — ЮKassa', { exact: true })).toBeVisible();
  if (forced) {
    await expect(mode).toBeDisabled();
    await expect(form.getByText('Тестовый режим задан на сервере. Списаний не будет.')).toBeVisible();
  } else {
    await expect(mode).toBeEnabled();
    await mode.selectOption('false');
    await expect(form.getByText('В боевом режиме с карты покупателя списываются деньги.')).toBeVisible();
    await mode.selectOption('true');
  }
  const first = form.locator('[name=robokassa_password_1]');
  const second = form.locator('[name=robokassa_password_2]');
  await expect(first).toHaveValue('');
  await expect(second).toHaveValue('');
  for (const path of ['/payment/success', '/payment/fail', '/api/payments/webhook']) {
    await expect(form.getByText(new URL(path, baseURL).href, { exact: true })).toBeVisible();
  }
  const nextSave = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === '/api/admin/settings');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  expect((await nextSave).status()).toBe(200);
  const switched = await (await page.request.get('/api/admin/settings', { headers })).json();
  assertCredentials(switched);
  expect(switched.payment_provider).toBe('robokassa');
  expect(switched.robokassa_is_test).toBe(!forced);
  await expect(form.getByText('Сохранено в настройках — Robokassa', { exact: true })).toBeVisible();

  await first.fill('replacement-qa-password');
  const clear = form.locator('[name=clear_robokassa_password_2]');
  await clear.check();
  await expect(second).toBeDisabled();
  await clear.uncheck();
  await expect(second).toBeEnabled();
  await clear.check();
  const replacement = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === '/api/admin/settings');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  const replaced = await replacement;
  expect(replaced.status()).toBe(200);
  expect(replaced.request().postDataJSON()).toEqual({ expected_updated_at: switched.updated_at, robokassa_password_1: 'replacement-qa-password', robokassa_password_2: null });
  const result = await replaced.json();
  expect(result).toMatchObject({ robokassa_password_1_configured: true, robokassa_password_2_configured: false, yookassa_secret_key_configured: true });
  for (const key of secrets) expect(result).not.toHaveProperty(key);
  await expect(first).toHaveValue('');
  await expect(clear).toHaveCount(0);
  await page.reload();
  await openAdminSection(page, 'Платёжный шлюз');
  await expect(first).toHaveAttribute('placeholder', 'Значение сохранено');
  await expect(second).toHaveAttribute('placeholder', 'Введите значение');
  await expect(first).toBeVisible();
  await expect(form.getByText(new URL('/payment/success', baseURL).href, { exact: true })).toBeVisible();
  expect(await page.content()).not.toContain('replacement-qa-password');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.screenshot({ path: testInfo.outputPath('payment-settings.png'), fullPage: true });
  for (const width of [320, 390, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(mode).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    const tops = await form.locator('[name=robokassa_merchant_login], [name=robokassa_password_1], [name=robokassa_password_2]')
      .evaluateAll(inputs => inputs.map(input => input.getBoundingClientRect().top));
    expect(tops).toHaveLength(3);
    if (width >= 768) expect(Math.max(...tops) - Math.min(...tops), 'payment inputs at ' + width).toBeLessThanOrEqual(1);
    if ([320, 768, 1440].includes(width)) {
      await mode.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      if (width < 1024) await expect(page.locator('#admin-navigation-panel')).not.toBeInViewport();
      await page.screenshot({ path: testInfo.outputPath('payment-mode-' + width + '.png'), scale: 'css', animations: 'disabled' });
    }
  }
  await openAdminSection(page, 'График работы');
  const sunday = page.getByRole('checkbox', { name: 'Выходной день, Воскресенье', exact: true });
  await sunday.check();
  await expect(form.getByLabel('Время открытия: Воскресенье', { exact: true })).toHaveCount(0);
  await sunday.uncheck();
  await expect(form.getByLabel('Время открытия: Воскресенье', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Круглосуточно \(24\/7\)/ }).click();
  for (const closing of await page.getByRole('textbox', { name: /^Время закрытия:/ }).all()) await expect(closing).toHaveValue('24:00');
  const scheduleSaved = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === '/api/admin/settings');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  expect((await scheduleSaved).status()).toBe(200);
  const scheduled = await (await page.request.get('/api/admin/settings', { headers })).json();
  expect(scheduled.schedule).toHaveLength(7);
  for (const day of scheduled.schedule) expect(day).toMatchObject({ open_time: '00:00', close_time: '24:00', is_day_off: false });
  expect(scheduled.working_hours).toBe('Круглосуточно (24/7)');
  await page.reload();
  await openAdminSection(page, 'График работы');
  await expect(page.getByRole('textbox', { name: 'Время закрытия: Понедельник', exact: true })).toHaveValue('24:00');
  await page.goto('/privacy');
  await expect(page.locator('a[href="mailto:settings-audit@example.com"]').last()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('saved-legal-contacts.png'), fullPage: true });
  expect(consoleErrors.errors).toEqual([]);
});

test('storefront refreshes in place and protects a dirty title from another employee', async ({ page, context, baseURL, consoleErrors }) => {
  const login = await page.request.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  headers = { Authorization: `Bearer ${token}` };
  const initial = await page.request.get('/api/admin/settings', { headers });
  expect(initial.status()).toBe(200);
  const original = (await initial.json()).mobile_home;
  restore = { mobile_home: { collections_title: original.collections_title } };
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);

  const otherEmployee = async (title: string) => {
    const update = await page.request.patch('/api/admin/settings', { headers, data: { mobile_home: { collections_title: title } } });
    expect(update.status()).toBe(200);
    return (await update.json()).updated_at;
  };
  await page.goto('/admin/settings');
  await page.waitForLoadState('networkidle');
  const nav = page.getByRole('navigation', { name: 'Разделы настроек' });
  if (await nav.isVisible()) await nav.getByRole('button', { name: 'Приложение' }).click();
  const panel = await openAdminSection(page, 'Мобильное приложение');
  const title = panel.getByRole('textbox', { name: 'Подборки категорий', exact: true });
  await expect(title).toHaveValue(original.collections_title);

  await otherEmployee('Подборки недели');
  await expect(title).toHaveValue('Подборки недели');
  await title.fill('Подборки дня');
  const save = page.locator('main:visible #store-save');
  await expect(save).toBeEnabled();
  const version = await otherEmployee('К праздничному столу');
  const load = page.getByRole('button', { name: 'Загрузить изменения' });
  await expect(load).toBeVisible();
  await expect(title).toHaveValue('Подборки дня');
  await expect(save).toBeDisabled();
  await load.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /Назад|Отмена/ }).click();
  await expect(title).toHaveValue('Подборки дня');
  await load.click();
  await dialog.getByRole('button', { name: 'Загрузить', exact: true }).click();
  await expect(title).toHaveValue('К праздничному столу');
  await title.fill('Для всей семьи');
  const saved = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === '/api/admin/settings');
  await save.click();
  const result = await saved;
  expect(result.status()).toBe(200);
  expect(result.request().postDataJSON()).toMatchObject({ expected_updated_at: version });
  expect((await result.json()).mobile_home).toEqual({ ...original, collections_title: 'Для всей семьи' });
  await expect(title).toHaveValue('Для всей семьи');
  await expect(save).toBeDisabled();
  expect(consoleErrors.errors).toEqual([]);
});
