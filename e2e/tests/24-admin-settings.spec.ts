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
  restore = Object.fromEntries(fields.map(key => [key, original[key]]));
  const credentials = { robokassa_merchant_login: 'audit-inactive-shop', robokassa_password_1: 'audit-inactive-password-one', robokassa_password_2: 'audit-inactive-password-two', robokassa_is_test: true, yookassa_shop_id: 'audit-active-shop', yookassa_secret_key: 'audit-active-key' };
  expect((await page.request.patch('/api/admin/settings', { headers, data: { ...credentials, payment_provider: 'yookassa' } })).status()).toBe(200);
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => { if (top === window) { sessionStorage.setItem('admin_access_token', token); localStorage.setItem('pobeda_cookie_consent', 'accepted'); } }, token);
  await page.goto('/admin/settings');
  await page.waitForLoadState('networkidle');
  const name = 'Settings audit ' + Date.now();
  await page.locator('[name=shop_name]').fill(name);
  await page.locator('[name=email]').fill('settings-audit@example.com');
  const saved = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === '/api/admin/settings');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  expect((await saved).status()).toBe(200);
  const current = await (await page.request.get('/api/admin/settings', { headers })).json();
  for (const [field, value] of Object.entries(credentials)) expect(current[field], field).toBe(value);
  expect(current.shop_name).toBe(name);
  expect(current.email).toBe('settings-audit@example.com');
  await page.reload();
  await expect(page.locator('[name=shop_name]')).toHaveValue(name);
  await page.locator('[name=payment_provider]').selectOption('robokassa');
  await expect(page.locator('[name=robokassa_merchant_login]')).toHaveValue(credentials.robokassa_merchant_login);
  await expect(page.locator('[name=robokassa_is_test]')).toHaveValue('true');
  const nextSave = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === '/api/admin/settings');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  expect((await nextSave).status()).toBe(200);
  const switched = await (await page.request.get('/api/admin/settings', { headers })).json();
  for (const [field, value] of Object.entries(credentials)) expect(switched[field], field).toBe(value);
  expect(switched.payment_provider).toBe('robokassa');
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
  await expect(page.getByRole('textbox', { name: 'Время закрытия: Понедельник', exact: true })).toHaveValue('24:00');
  await page.goto('/privacy');
  await expect(page.locator('a[href="mailto:settings-audit@example.com"]').last()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('saved-legal-contacts.png'), fullPage: true });
  expect(consoleErrors.errors).toEqual([]);
});
