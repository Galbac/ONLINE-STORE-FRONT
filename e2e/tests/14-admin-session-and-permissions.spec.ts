import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('rejected admin session returns to the same page without clearing the customer session', async ({ page, context }) => {
  await context.addInitScript(() => { if (window.top === window) localStorage.setItem('pobeda_cookie_consent', 'accepted'); });
  const customer = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  const customerToken = (await customer.json()).access_token;
  await page.goto('/admin/login');
  await page.locator('[name=login]:visible').fill('+79990000001');
  await page.locator('[name=password]:visible').fill('StrongPassword123');
  await page.locator('[type=submit]:visible').click();
  await page.waitForURL('**/admin/dashboard');
  await page.goto('/admin/banners?view=regression');
  await expect(page.getByRole('heading', { name: 'Маркетинговые баннеры', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Добавить баннер', exact: true }).click();
  await page.getByPlaceholder('Свежие яблоки со скидкой 20%').fill('Unauthenticated regression');
  const rejected = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/admin/banners');
  await page.locator('main form').evaluate((form, token) => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('admin_access_token', 'invalid-audit-token');
    (form as HTMLFormElement).requestSubmit();
  }, customerToken);
  expect((await rejected).status()).toBe(401);
  await page.waitForURL(url => url.pathname === '/admin/login');
  expect(new URL(page.url()).searchParams.get('next')).toBe('/admin/banners?view=regression');
  expect(await page.evaluate(() => localStorage.getItem('access_token'))).toBe(customerToken);
  expect(await page.evaluate(() => localStorage.getItem('admin_access_token'))).toBeNull();
});

test('courier dashboard shows inventory without requesting forbidden financial or order data', async ({ page, context, consoleErrors }) => {
  await context.addInitScript(() => { if (window.top === window) localStorage.setItem('pobeda_cookie_consent', 'accepted'); });
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  const headers = { Authorization: `Bearer ${(await auth.json()).access_token}` };
  const suffix = Date.now().toString();
  const created = await page.request.post('/api/admin/staff', { headers, data: { name: `Dashboard courier ${suffix}`, phone: `+7993${suffix.slice(-7)}`, role: 'courier', password: 'StrongPassword123' } });
  expect(created.status()).toBe(201);
  const courier = await created.json();
  try {
    let forbiddenRequests = 0;
    page.on('request', request => {
      if (['/api/admin/orders', '/api/admin/dashboard/analytics', '/api/admin/dashboard/sales'].includes(new URL(request.url()).pathname)) forbiddenRequests += 1;
    });
    await page.goto('/admin/login');
    await page.locator('[name=login]:visible').fill(courier.phone);
    await page.locator('[name=password]:visible').fill('StrongPassword123');
    await page.locator('[type=submit]:visible').click();
    await page.waitForURL('**/admin/dashboard');
    await expect(page.getByRole('heading', { name: 'Обзор магазина', exact: true })).toBeVisible();
    await expect(page.getByText('Выручка', { exact: true })).toHaveCount(0);
    const courierLogin = await page.request.post('/api/admin/auth/login', { data: { login: courier.phone, password: 'StrongPassword123' } });
    expect(courierLogin.status()).toBe(200);
    const courierHeaders = { Authorization: `Bearer ${(await courierLogin.json()).access_token}` };
    const summary = await page.request.get('/api/admin/dashboard', { headers: courierHeaders });
    expect(summary.status()).toBe(200);
    expect((await summary.json()).sales).toBeNull();
    for (const path of ['/api/admin/dashboard/analytics', '/api/admin/dashboard/sales', '/api/admin/orders']) {
      expect((await page.request.get(path, { headers: courierHeaders })).status()).toBe(403);
    }
    expect(forbiddenRequests).toBe(0);
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    expect((await page.request.delete(`/api/admin/staff/${courier.id}`, { headers })).status()).toBe(200);
  }
});
