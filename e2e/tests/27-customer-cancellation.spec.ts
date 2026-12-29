import { openOrderPane } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });
let cleanup: { productId: number; orderId?: number; storeId: number; admin: Record<string, string>; customer: Record<string, string> } | undefined;
test.afterEach(async ({ request }) => {
  if (!cleanup) return;
  if (cleanup.orderId) {
    const order = await (await request.get(`/api/admin/orders/${cleanup.orderId}`, { headers: cleanup.admin })).json();
    if (order.status !== 'cancelled') expect((await request.post(`/api/admin/orders/${cleanup.orderId}/cancel`, { headers: cleanup.admin, data: { reason: 'Customer cancellation audit cleanup' } })).status()).toBe(200);
  }
  const cart = await (await request.get(`/api/cart?store_id=${cleanup.storeId}`, { headers: cleanup.customer })).json();
  for (const item of cart.items.filter((item: { product_id: number }) => item.product_id === cleanup!.productId)) {
    expect((await request.delete(`/api/cart/items/${item.id}?store_id=${cleanup.storeId}`, { headers: cleanup.customer })).status()).toBe(200);
  }
  expect((await request.delete(`/api/admin/products/${cleanup.productId}`, { headers: cleanup.admin })).status()).toBe(200);
  cleanup = undefined;
});

test('customer cancellation retries a failed action, updates whole-history counters, restores stock and appears in the admin card', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(60000);
  const login = async (phone: string) => {
    const response = await page.request.post('/api/auth/login', { data: { login: phone, password: 'StrongPassword123' } });
    expect(response.status()).toBe(200);
    return (await response.json()).access_token as string;
  };
  const adminToken = await login('+79990000001'), customerToken = await login('+79990000003');
  const admin = { Authorization: `Bearer ${adminToken}` }, customer = { Authorization: `Bearer ${customerToken}` };
  const category = (await (await page.request.get('/api/categories')).json()).items[0];
  const store = (await (await page.request.get('/api/delivery/pickup-points')).json()).items[0];
  const originalCounts = (await (await page.request.get('/api/profile/orders?limit=1', { headers: customer })).json()).status_counts as Record<string, number>;
  const created = await page.request.post('/api/admin/products', { headers: admin, data: { name: `Customer cancellation ${Date.now()}`, slug: `customer-cancellation-${Date.now()}`, category_id: category.id, price: '5000', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 10, low_stock_threshold: 0 } });
  expect(created.status()).toBe(201);
  const product = await created.json();
  cleanup = { productId: product.id, storeId: store.id, admin, customer };
  expect((await page.request.patch(`/api/admin/products/${product.id}/stores/${store.id}`, { headers: admin, data: { stock_quantity: 10, price: '5000' } })).status()).toBe(200);
  expect((await (await page.request.get(`/api/cart?store_id=${store.id}`, { headers: customer })).json()).items).toHaveLength(0);
  expect((await page.request.post(`/api/cart/items?store_id=${store.id}`, { headers: customer, data: { product_id: product.id, quantity: 1 } })).status()).toBe(201);
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  const placed = await page.request.post(`/api/orders?store_id=${store.id}`, { headers: customer, data: { delivery_type: 'pickup', pickup_point_id: store.id, payment_method: 'on_delivery', customer_name: 'Проверка отмены покупателем', customer_phone: '+79990000003', delivery_date: tomorrow.toISOString().slice(0, 10) } });
  expect(placed.status()).toBe(201);
  const order = await placed.json(); cleanup.orderId = order.id;
  const getStock = async () => (await (await page.request.get(`/api/admin/products/${product.id}/stores`, { headers: admin })).json()).find((item: { store_id: number }) => item.store_id === store.id);
  expect(Number((await getStock()).stock_quantity)).toBe(9);
  expect(Number((await getStock()).reserved_quantity)).toBe(1);
  await context.addCookies([{ name: 'access_token', value: customerToken, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => { if (top === window) { localStorage.setItem('access_token', token); localStorage.setItem('pobeda_cookie_consent', 'accepted'); localStorage.setItem('pwa_dismissed', String(Date.now())); } }, customerToken);
  let rejectOnce = true;
  await page.route(`**/api/orders/${order.id}/cancel`, async route => {
    if (rejectOnce) { rejectOnce = false; await route.fulfill({ status: 503, json: { detail: 'Audit cancellation unavailable' } }); }
    else await route.continue();
  });
  await page.goto(`/profile/orders?status=new&q=${encodeURIComponent(order.order_number)}`);
  await expect(page.locator('main article')).toHaveCount(1);
  for (const status of [503, 200]) {
    await page.getByRole('button', { name: 'Отменить заказ', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Отменить заказ?', exact: true });
    const response = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/orders/${order.id}/cancel`);
    await dialog.getByRole('button', { name: 'Да, отменить заказ', exact: true }).click();
    expect((await response).status()).toBe(status);
    if (status === 503) {
      await expect(page.locator('main').getByRole('alert')).toContainText('Audit cancellation unavailable');
      expect((await (await page.request.get(`/api/admin/orders/${order.id}`, { headers: admin })).json()).status).toBe('new');
      expect(Number((await getStock()).stock_quantity)).toBe(9);
    }
  }
  await expect(page.locator('main article')).toHaveCount(0);
  const counts = (await (await page.request.get('/api/profile/orders?limit=1', { headers: customer })).json()).status_counts as Record<string, number>;
  expect(counts.new ?? 0).toBe(originalCounts.new ?? 0);
  expect(counts.cancelled).toBe((originalCounts.cancelled ?? 0) + 1);
  await expect(page.getByRole('button', { name: /Отмененные/ })).toContainText(String(counts.cancelled));
  await page.getByRole('button', { name: /Отмененные/ }).click();
  await expect(page.locator('main article')).toHaveCount(1);
  await expect(page.locator('main article').getByRole('status', { name: 'Статус заказа' })).toHaveText('Отменён');
  await page.waitForLoadState('networkidle');
  await page.reload();
  await expect(page.locator('main article').getByRole('status', { name: 'Статус заказа' })).toHaveText('Отменён');
  const stock = await getStock(); expect(Number(stock.stock_quantity)).toBe(10); expect(Number(stock.reserved_quantity)).toBe(0);
  const detail = await (await page.request.get(`/api/admin/orders/${order.id}`, { headers: admin })).json();
  expect(detail.cancel_reason).toBe('Отмена покупателем из личного кабинета');
  expect(detail.status_history.filter((item: { status: string }) => item.status === 'cancelled')).toHaveLength(1);
  expect(detail.status_history.find((item: { status: string }) => item.status === 'cancelled').comment).toBe(detail.cancel_reason);
  expect((await page.request.post(`/api/orders/${order.id}/cancel`, { headers: customer, data: {} })).status()).toBe(400);
  expect((await (await page.request.get(`/api/admin/orders/${order.id}`, { headers: admin })).json()).status_history).toHaveLength(detail.status_history.length);
  await context.addCookies([{ name: 'admin_access_token', value: adminToken, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => { if (top === window) sessionStorage.setItem('admin_access_token', token); }, adminToken);
  await page.goto(`/admin/orders/${order.id}`);
  await expect(page.getByRole('heading', { level: 1, name: order.order_number, exact: true })).toBeVisible();
  await expect(page.locator('main:visible')).toHaveCount(1);
  await expect(page.locator('main:visible')).toContainText(order.order_number);
  await expect(page.locator('main:visible')).toContainText(detail.cancel_reason);
  await openOrderPane(page, 'Статус');
  const history = page.getByRole('heading', { name: 'История статусов', exact: true }).locator('..');
  await expect(history).toContainText(detail.cancel_reason);
  await page.screenshot({ path: testInfo.outputPath('customer-cancellation-admin.png'), fullPage: true });
  await testInfo.attach('customer-cancellation-evidence', { body: JSON.stringify({ order_id: order.id, product_id: product.id, store_id: store.id, stock, counts, status_history: detail.status_history }, null, 2), contentType: 'application/json' });
  expect(consoleErrors.errors).toEqual([]);
});
