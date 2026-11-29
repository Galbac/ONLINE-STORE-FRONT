import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

const statuses = [
  ['pending_payment', 'Ожидает оплаты'], ['new', 'Новый'], ['confirmed', 'Подтверждён'],
  ['awaiting_confirmation', 'Ожидает подтверждения'], ['assembling', 'Собирается'], ['assembled', 'Собран'],
  ['ready_for_pickup', 'Готов к выдаче'], ['delivering', 'Доставляется'], ['delivered', 'Доставлен'],
  ['completed', 'Выполнен'], ['cancelled', 'Отменён'],
] as const;

test('customer list and detail fallback preserve every backend order status', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(180000);
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  const headers = { Authorization: `Bearer ${token}` };
  const listResponse = await page.request.get('/api/profile/orders?limit=1', { headers });
  expect(listResponse.status()).toBe(200);
  const list = await listResponse.json();
  const candidate = list.items[0];
  expect(candidate.id).toBeGreaterThan(0);
  const detailResponse = await page.request.get(`/api/orders/${candidate.id}`, { headers });
  expect(detailResponse.status()).toBe(200);
  const detail = await detailResponse.json();
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
  }, token);
  let currentStatus: string = 'completed';
  await page.route('**/api/profile/orders?*', route => route.fulfill({ json: {
    ...list, total: 1, items: [{ ...candidate, status: currentStatus, delivery_type: 'pickup' }],
  } }));
  await page.route(`**/api/orders/${candidate.id}`, route => route.fulfill({ json: {
    ...detail, status: currentStatus, payment: null, payment_status: 'paid', delivery_type: 'pickup',
  } }));
  await page.route(`**/api/orders/${candidate.id}/status`, route => route.fulfill({ json: {
    id: candidate.id, order_number: candidate.order_number, status: currentStatus, status_label: null,
    payment_status: 'paid', payment_status_label: 'Оплачен', delivery_type: 'pickup', updated_at: detail.updated_at,
  } }));
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const [status, label] of statuses) {
      currentStatus = status;
      await page.goto('/profile/orders');
      const card = page.locator('main article').filter({ hasText: candidate.order_number });
      await expect(card.getByRole('status', { name: 'Статус заказа' })).toHaveText(label);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      if (status === 'completed' || status === 'ready_for_pickup') await page.screenshot({ path: testInfo.outputPath(`list-${status}-${width}.png`), fullPage: true });
      await page.waitForLoadState('networkidle');
      await page.goto(`/profile/orders/${candidate.id}`);
      await expect(page.locator('main').getByRole('status', { name: 'Статус заказа' })).toHaveText(label);
      await page.waitForLoadState('networkidle');
    }
  }
  expect(consoleErrors.errors).toEqual([]);
});
