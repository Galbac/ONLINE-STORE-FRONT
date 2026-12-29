import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('admin login rejects bad credentials and customer roles, preserves the customer session and recovers', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: testInfo.project.name === 'Mobile Safari' ? 390 : 1440, height: 1000 });
  const customerLogin = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(customerLogin.status()).toBe(200);
  const customerToken: string = (await customerLogin.json()).access_token;
  await context.addCookies([{ name: 'access_token', value: customerToken, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, customerToken);
  await page.goto('/admin/orders');
  await page.waitForURL('**/admin/login?next=*');
  await page.waitForLoadState('networkidle');
  const form = page.locator('form:visible');
  const login = form.locator('[name=login]'), password = form.locator('[name=password]');
  const submit = form.locator('[type=submit]');
  await submit.click();
  await expect(page.getByText('Введите email или телефон.', { exact: true })).toBeVisible();
  const attempt = async (phone: string, expected: number) => {
    await login.fill(phone);
    await password.fill('StrongPassword123');
    const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/admin/auth/login' && r.request().method() === 'POST');
    await submit.click();
    expect((await response).status()).toBe(expected);
  };
  await attempt(`+7997${Date.now().toString().slice(-7)}`, 401);
  await expect(page.getByText('Не удалось войти. Проверьте email, телефон или пароль.', { exact: true })).toBeVisible();
  await attempt('+79990000003', 403);
  await expect(page.getByText('У этой учетной записи нет доступа к админке.', { exact: true })).toBeVisible();
  expect(await page.evaluate(token => localStorage.getItem('access_token') === token, customerToken)).toBe(true);
  expect(await page.evaluate(() => !sessionStorage.getItem('admin_access_token') && !localStorage.getItem('admin_access_token'))).toBe(true);
  expect((await context.cookies()).some(cookie => cookie.name === 'admin_access_token')).toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('customer-role-denied.png'), fullPage: true });
  await attempt('+79990000001', 200);
  await page.waitForURL('**/admin/orders');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: /^Заказы(?:\s+\d+)?$/, level: 1 })).toBeVisible();
  expect(await page.evaluate(token => localStorage.getItem('access_token') === token, customerToken)).toBe(true);
  expect(consoleErrors.errors).toEqual([]);
});
