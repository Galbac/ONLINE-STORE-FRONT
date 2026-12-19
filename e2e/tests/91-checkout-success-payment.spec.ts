import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

const cases = [
  { name: 'pending pickup', status: 'pending', method: 'online', type: 'pickup', pay: true, url: true },
  { name: 'failed provider creation', status: 'unpaid', method: 'online', type: 'delivery', pay: true, url: false },
  { name: 'paid pickup', status: 'paid', method: 'online', type: 'pickup', pay: false, url: true },
  { name: 'reserved payment', status: 'waiting_for_capture', method: 'online', type: 'pickup', pay: false, url: true },
  { name: 'unknown cash payment', status: null, method: 'on_delivery', type: 'delivery', pay: false, url: false },
  { name: 'outdated payment of the same order', status: 'pending', method: 'online', type: 'pickup', pay: true, url: true, stale: true },
  { name: 'another order payment', status: 'pending', method: 'online', type: 'pickup', pay: true, url: true, otherOrder: true },
] as const;

for (const scenario of cases) {
  test(`checkout success: ${scenario.name} preserves payment and fulfillment facts`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
    const login = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
    expect(login.status()).toBe(200);
    const token = (await login.json()).access_token as string;
    const headers = { Authorization: `Bearer ${token}` };
    const orders = await page.request.get('/api/profile/orders?limit=1', { headers });
    expect(orders.status()).toBe(200);
    const id = (await orders.json()).items[0]?.id as number;
    expect(id).toBeGreaterThan(0);
    const response = await page.request.get(`/api/orders/${id}`, { headers });
    expect(response.status()).toBe(200);
    const order = await response.json();
    await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
    await context.addInitScript(token => {
      localStorage.setItem('access_token', token);
      localStorage.setItem('pobeda_cookie_consent', 'accepted');
      localStorage.setItem('pwa_dismissed', String(Date.now()));
      localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
    }, token);
    const orderStatus = scenario.pay ? 'pending_payment' : 'new';
    await page.route(`**/api/orders/${id}`, route => route.fulfill({ json: {
      ...order, status: orderStatus, payment_method: scenario.method, payment_status: scenario.status, delivery_type: scenario.type,
      payment: scenario.url ? { ...order.payment, id: 'stale' in scenario ? 999998 : 999999, status: scenario.status } : null,
    } }));
    await page.route(`**/api/orders/${id}/status`, route => route.fulfill({ json: {
      id, order_number: order.order_number, status: orderStatus, payment_status: scenario.status, payment_status_label: null,
      delivery_type: scenario.type, updated_at: order.updated_at,
    } }));
    await page.route('**/api/payments/999999', route => route.fulfill({ json: {
      id: 999999, order_id: 'otherOrder' in scenario ? id + 1 : id, order_number: order.order_number,
      amount: order.final_price, currency: 'RUB', status: scenario.status, provider: 'yookassa',
      payment_url: scenario.url ? 'https://payments.example.test/checkout-test' : null,
      created_at: order.created_at, updated_at: order.updated_at,
    } }));
    await page.goto(`/checkout/success?order_id=${id}&payment_id=999999`);
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect(page.getByRole('heading', { name: 'Заказ успешно оформлен!' })).toBeVisible();
      const main = page.locator('main');
      await expect(main).not.toContainText('уже передали его на сборку');
      await expect(main).not.toContainText('доставим продукты прямо к вашей двери');
      const pay = main.getByRole('link', { name: 'Оплатить заказ', exact: true });
      if (scenario.pay) {
        await expect(pay).toHaveAttribute('href', scenario.url && !('otherOrder' in scenario) && !('stale' in scenario)
          ? 'https://payments.example.test/checkout-test' : `/profile/orders/${id}`);
        await expect(main).toContainText('Завершите онлайн-оплату');
      } else {
        await expect(pay).toHaveCount(0);
        if (scenario.type === 'pickup') await expect(main).toContainText('когда заказ будет готов к выдаче');
      }
      if (scenario.status === null) await expect(main).not.toContainText('Оплачен');
      if (scenario.status === 'waiting_for_capture') {
        await expect(main).toContainText('Средства зарезервированы');
        await expect(main).not.toContainText('waiting_for_capture');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`success-${width}.png`), fullPage: true });
      await page.waitForLoadState('networkidle');
    }
    expect(consoleErrors.errors).toEqual([]);
  });
}
