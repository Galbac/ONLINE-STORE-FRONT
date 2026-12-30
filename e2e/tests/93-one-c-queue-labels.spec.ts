import { confirmOrderCancellation, openOrderPane, openOrderCancellation } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('admin order shows readable synchronization queue states without narrow-card overflow', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(120000);
  const auth = async (phone: string) => {
    const login = await page.request.post('/api/auth/login', { data: { login: phone, password: 'StrongPassword123' } });
    expect(login.status()).toBe(200);
    return (await login.json()).access_token as string;
  };
  const token = await auth('+79990000001');
  const headers = { Authorization: `Bearer ${token}` };
  const customer = { Authorization: `Bearer ${await auth('+79990000003')}` };
  const store = (await (await page.request.get('/api/delivery/pickup-points')).json()).items[0];
  const category = (await (await page.request.get('/api/categories')).json()).items[0];
  const suffix = Date.now().toString();
  const created = await page.request.post('/api/admin/products', { headers, data: {
    name: `Synchronization labels ${suffix}`, slug: `synchronization-labels-${suffix}`, category_id: category.id,
    price: '5000', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 10, low_stock_threshold: 0,
  } });
  expect(created.status()).toBe(201);
  const product = await created.json();
  let orderId: number | undefined;
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
  try {
    expect((await page.request.patch(`/api/admin/products/${product.id}/stores/${store.id}`, { headers, data: { stock_quantity: 10, price: '5000' } })).status()).toBe(200);
    for (const width of [390, 768, 1440]) {
      const cart = await page.request.get(`/api/cart?store_id=${store.id}`, { headers: customer });
      expect((await cart.json()).items).toHaveLength(0);
      expect((await page.request.post(`/api/cart/items?store_id=${store.id}`, { headers: customer, data: { product_id: product.id, quantity: 1 } })).status()).toBe(201);
      const orderResponse = await page.request.post(`/api/orders?store_id=${store.id}`, { headers: customer, data: {
        delivery_type: 'pickup', pickup_point_id: store.id, payment_method: 'on_delivery',
        customer_name: 'Проверка статусов синхронизации', customer_phone: '+79990000003',
      } });
      expect(orderResponse.status()).toBe(201);
      const order = await orderResponse.json();
      orderId = order.id;
      await page.setViewportSize({ width, height: 1000 });
      const verify = async (status: string, label: string) => {
        await page.waitForLoadState('networkidle');
        await page.reload();
        await openOrderPane(page, 'Статус');
        await expect(page.getByRole('heading', { name: order.order_number, exact: true })).toBeVisible();
        const detail = await page.request.get(`/api/admin/orders/${order.id}`, { headers });
        expect((await detail.json()).sync_status).toBe(status);
        await expect(page.locator('main:visible').getByText(label, { exact: true }).filter({ visible: true }).first()).toBeVisible();
        await expect(page.locator('main:visible')).not.toContainText(status);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await page.screenshot({ path: testInfo.outputPath(`sync-${status}-${width}.png`), fullPage: true });
        await page.waitForLoadState('networkidle');
      };
      await page.goto(`/admin/orders/${order.id}`);
      await page.waitForLoadState('networkidle');
      await verify('pending', 'В очереди');
      await openOrderPane(page, 'Клиент');
      const comments = page.locator('main form').filter({ has: page.locator('[name=internal_comment]') });
      await comments.locator('[name=comment]').fill(`Проверка очереди ${width}`);
      const updated = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/admin/orders/${order.id}`);
      await comments.getByRole('button', { name: 'Сохранить', exact: true }).click();
      expect((await updated).status()).toBe(200);
      await verify('pending_update', 'Ожидает обновления');
      await page.locator('select[name=status]').selectOption('awaiting_confirmation');
      const statusUpdated = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/admin/orders/${order.id}/status`);
      await page.getByRole('button', { name: 'Сменить статус', exact: true }).click();
      expect((await statusUpdated).status()).toBe(200);
      await verify('pending_status_update', 'Ожидает передачи статуса');
      await openOrderCancellation(page);
      const cancelled = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/admin/orders/${order.id}/cancel`);
      await page.getByRole('button', { name: 'Отменить заказ', exact: true }).click();
      await confirmOrderCancellation(page);
      expect((await cancelled).status()).toBe(200);
      await verify('pending_cancel', 'Ожидает передачи отмены');
      orderId = undefined;
    }
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    if (orderId !== undefined) await page.request.post(`/api/admin/orders/${orderId}/cancel`, { headers, data: { reason: 'Synchronization labels cleanup' } });
    const cart = await (await page.request.get(`/api/cart?store_id=${store.id}`, { headers: customer })).json();
    for (const item of cart.items.filter((item: { product_id: number }) => item.product_id === product.id)) {
      expect((await page.request.delete(`/api/cart/items/${item.id}?store_id=${store.id}`, { headers: customer })).status()).toBe(200);
    }
    expect((await page.request.delete(`/api/admin/products/${product.id}`, { headers })).status()).toBe(200);
  }
});
