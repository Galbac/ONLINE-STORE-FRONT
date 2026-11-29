import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const failedRefreshStatus of [null, 503, 401]) {
for (const width of [390, 768, 1440]) {
test(`payment status reconciliation handles ${failedRefreshStatus ?? 'success'} at ${width}px before showing the order`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  const headers = { Authorization: `Bearer ${token}` };
  const listed = await page.request.get('/api/profile/orders?limit=1', { headers });
  expect(listed.status()).toBe(200);
  const id = (await listed.json()).items[0].id as number;
  const response = await page.request.get(`/api/orders/${id}`, { headers });
  expect(response.status()).toBe(200);
  const original = await response.json();
  const paymentId = 980001;
  let settled = false, orderReads = 0, statusReads = 0;
  let rejectRefresh = failedRefreshStatus !== null;
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    if (location.pathname.startsWith('/profile/orders/')) localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
  }, token);
  await page.route(`**/api/orders/${id}`, route => {
    orderReads++;
    if (settled && rejectRefresh && failedRefreshStatus !== null) {
      return route.fulfill({ status: failedRefreshStatus, json: { detail: 'Order reconciliation temporarily unavailable' } });
    }
    return route.fulfill({ json: { ...original, status: settled ? 'new' : 'pending_payment',
      payment_status: settled ? 'paid' : 'waiting_for_capture', payment_method: 'online',
      payment: { ...original.payment, id: paymentId, amount: '5000', status: settled ? 'paid' : 'waiting_for_capture', provider: 'yookassa', payment_url: null } } });
  });
  await page.route(`**/api/orders/${id}/status`, route => {
    statusReads++;
    return route.fulfill({ json: { id, order_id: id, order_number: original.order_number,
      status: settled ? 'new' : 'pending_payment', status_label: settled ? 'Новый' : 'Ожидает оплаты',
      payment_status: settled ? 'paid' : 'waiting_for_capture', updated_at: original.updated_at } });
  });
  await page.route(`**/api/payments/${paymentId}`, route => {
    settled = true;
    return route.fulfill({ json: { id: paymentId, order_id: id, order_number: original.order_number,
      status: 'paid', amount: '5000', currency: 'RUB', provider: 'yookassa', payment_url: null,
      paid_at: original.updated_at, created_at: original.created_at, updated_at: original.updated_at } });
  });
  {
    settled = false; orderReads = 0; statusReads = 0;
    rejectRefresh = failedRefreshStatus !== null;
    await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`/profile/orders/${id}`);
    if (failedRefreshStatus === 401) {
      await page.waitForURL(url => url.pathname === '/login');
      expect(await page.evaluate(() => localStorage.getItem('access_token'))).toBeNull();
      await expect(page.getByRole('status', { name: 'Статус заказа', exact: true })).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath(`order-payment-session-expired-${width}.png`), fullPage: true });
      await page.waitForLoadState('networkidle');
      expect(consoleErrors.errors).toEqual([]);
      return;
    }
    if (failedRefreshStatus === 503) {
      await expect(page.getByRole('heading', { name: 'Не удалось загрузить заказ', exact: true })).toBeVisible();
      await expect(page.locator('aside').getByText('Оплачено', { exact: true })).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath(`order-payment-refresh-failed-${width}.png`), fullPage: true });
      rejectRefresh = false;
      await page.waitForLoadState('networkidle');
      await page.reload();
    }
    await expect(page.locator('aside').getByText('Оплачено', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('status', { name: 'Статус заказа', exact: true })).toHaveText('Новый');
    if (failedRefreshStatus === null) {
      expect(orderReads).toBe(2);
      expect(statusReads).toBe(2);
    } else {
      expect(orderReads).toBeGreaterThanOrEqual(3);
      expect(statusReads).toBeGreaterThanOrEqual(3);
    }
    await expect(page.getByRole('button', { name: 'Оплатить заказ', exact: true })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`order-payment-reconciled-${width}.png`), fullPage: true });
    await page.waitForLoadState('networkidle');
  }
  expect(consoleErrors.errors).toEqual([]);
});
}
}
