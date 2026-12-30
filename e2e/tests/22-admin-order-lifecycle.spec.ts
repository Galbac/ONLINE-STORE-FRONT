import { confirmOrderCancellation } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('order comments, confirmation and cancellation agree with customer data and stock', async ({ page, context }) => {
  test.setTimeout(60000);
  await context.addInitScript(() => { if (window.top === window) localStorage.setItem('pobeda_cookie_consent', 'accepted'); });
  const login = async (phone: string) => {
    const response = await page.request.post('/api/auth/login', { data: { login: phone, password: 'StrongPassword123' } });
    expect(response.status()).toBe(200);
    return { Authorization: `Bearer ${(await response.json()).access_token}` };
  };
  const admin = await login('+79990000001');
  const customer = await login('+79990000003');
  const category = (await (await page.request.get('/api/categories')).json()).items[0];
  const store = (await (await page.request.get('/api/delivery/pickup-points')).json()).items[0];
  const query = '?store_id=' + store.id;
  const suffix = Date.now().toString();
  const created = await page.request.post('/api/admin/products', { headers: admin, data: {
    name: `Order lifecycle ${suffix}`, slug: `order-lifecycle-${suffix}`, category_id: category.id,
    price: '5000', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 10, low_stock_threshold: 0,
  } });
  expect(created.status()).toBe(201);
  const product = await created.json();
  let id: number | undefined;
  let cancelled = false;
  try {
    expect((await page.request.patch(`/api/admin/products/${product.id}/stores/${store.id}`, { headers: admin, data: { stock_quantity: 10, price: '5000' } })).status()).toBe(200);
    await page.request.delete('/api/cart' + query, { headers: customer });
    expect((await page.request.post('/api/cart/items' + query, { headers: customer, data: { product_id: product.id, quantity: 1 } })).status()).toBe(201);
    const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
    const order = await page.request.post('/api/orders' + query, { headers: customer, data: {
      delivery_type: 'pickup', pickup_point_id: store.id, payment_method: 'on_delivery',
      customer_name: 'Проверка заказа', customer_phone: '+79990000003', delivery_date: tomorrow.toISOString().slice(0, 10),
    } });
    expect(order.status()).toBe(201);
    id = (await order.json()).id;
    const getOrder = () => page.request.get(`/api/admin/orders/${id}`, { headers: admin }).then(response => response.json());
    await page.goto('/admin/login?next=' + encodeURIComponent('/admin/orders/' + id));
    await page.locator('[name=login]:visible').fill('+79990000001');
    await page.locator('[name=password]:visible').fill('StrongPassword123');
    await page.locator('[type=submit]:visible').click();
    await page.waitForURL('**/admin/orders/' + id);
    const openPane = async (name: string) => {
      const tab = page.getByRole('button', { name, exact: true });
      if (await tab.isVisible()) await tab.click();
    };
    await openPane('Клиент');
    const comments = page.locator('main form').filter({ has: page.locator('[name=internal_comment]') });
    const publicComment = 'Комментарий клиенту ' + suffix;
    const privateComment = 'Служебная информация ' + suffix;
    await comments.locator('[name=comment]').fill(publicComment);
    await comments.locator('[name=internal_comment]').fill(privateComment);
    const save = async (expected: number) => {
      const response = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === `/api/admin/orders/${id}`);
      await comments.getByRole('button', { name: 'Сохранить', exact: true }).click();
      expect((await response).status()).toBe(expected);
    };
    await save(200);
    await page.reload();
    await openPane('Клиент');
    await expect(comments.locator('[name=internal_comment]')).toHaveValue(privateComment);
    await expect(comments.locator('[name=comment]')).toHaveValue(publicComment);
    expect((await getOrder()).internal_comment).toBe(privateComment);
    await comments.locator('[name=internal_comment]').fill('x'.repeat(501));
    await save(400);
    await expect(page.locator('main').getByRole('alert')).toBeVisible();
    expect((await getOrder()).internal_comment).toBe(privateComment);
    await page.reload();
    await openPane('Клиент');
    await comments.locator('[name=comment]').fill(publicComment + ' обновлён');
    await save(200);
    expect((await getOrder()).internal_comment).toBe(privateComment);
    const customerOrder = await (await page.request.get(`/api/orders/${id}`, { headers: customer })).json();
    expect(customerOrder.comment).toBe(publicComment + ' обновлён');
    expect(customerOrder).not.toHaveProperty('internal_comment');

    let release = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    const confirmRoute = `**/api/admin/orders/${id}/confirm`;
    await page.route(confirmRoute, async route => { await gate; await route.continue(); });
    await openPane('Статус');
    const confirmed = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api/admin/orders/${id}/confirm`);
    await page.getByRole('button', { name: 'Подтвердить', exact: true }).click();
    try {
      await expect(comments.getByRole('button', { name: 'Сохранить', exact: true, includeHidden: true })).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Отменить заказ', exact: true, includeHidden: true })).toBeDisabled();
    } finally { release(); }
    expect((await confirmed).status()).toBe(200);
    await page.unroute(confirmRoute);
    await expect.poll(async () => (await getOrder()).status).toBe('confirmed');
    await page.reload();
    await openPane('Статус');
    const sync = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api/admin/orders/${id}/sync-1c`);
    await page.getByRole('button', { name: 'Синхронизация 1С', exact: true }).click();
    const syncResponse = await sync;
    if (process.env.GROCERY_AUDIT_1C_ENABLED === 'true') {
      expect(syncResponse.status()).toBe(200);
      const synced = await syncResponse.json();
      expect(synced.sync_status).toBe('synced');
      expect(synced.external_1c_id).toBeTruthy();
      const saved = await getOrder();
      expect(saved.sync_status).toBe('synced');
      expect(saved.external_1c_id).toBe(synced.external_1c_id);
      await expect(page.getByText('Заказ синхронизирован с 1С.', { exact: true })).toBeVisible();
    } else {
      expect(syncResponse.status()).toBe(400);
      await expect(page.locator('main').getByRole('alert')).toContainText('Интеграция с 1С отключена');
    }
    expect((await getOrder()).status).toBe('confirmed');

    await openPane('Статус');
    await page.getByRole('main').getByText('Указать причину отмены', { exact: true }).click();
    const cancellation = page.locator('main form').filter({ has: page.getByRole('button', { name: 'Отменить заказ', exact: true }) });
    const reason = 'Контрольная отмена ' + suffix;
    await cancellation.locator('[name=reason]').fill(reason);
    await cancellation.getByRole('button', { name: 'Отменить заказ', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: /^Отменить заказ №/ });
    await expect(dialog).toContainText((await getOrder()).order_number);
    await dialog.getByRole('button', { name: 'Назад', exact: true }).click();
    expect((await getOrder()).status).toBe('confirmed');
    await expect(cancellation.locator('[name=reason]')).toHaveValue(reason);
    const removed = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api/admin/orders/${id}/cancel`);
    await cancellation.getByRole('button', { name: 'Отменить заказ', exact: true }).click();
    await confirmOrderCancellation(page);
    expect((await removed).status()).toBe(200);
    cancelled = true;
    await page.reload();
    const finalOrder = await getOrder();
    expect(finalOrder.status).toBe('cancelled');
    expect(finalOrder.cancel_reason).toBe(reason);
    expect(finalOrder.internal_comment).toBe(privateComment);
    const stocks = await (await page.request.get(`/api/admin/products/${product.id}/stores`, { headers: admin })).json();
    const stock = stocks.find((item: { store_id: number }) => item.store_id === store.id);
    expect(Number(stock.stock_quantity)).toBe(10);
    expect(Number(stock.reserved_quantity)).toBe(0);
    await expect(page.getByRole('button', { name: 'Отменить заказ', exact: true, includeHidden: true })).toHaveCount(0);
    const rejected = await page.request.post(`/api/admin/orders/${id}/cancel`, { headers: admin, data: { reason } });
    expect(rejected.status()).toBe(400);
    expect((await rejected.json()).detail).toContain('Заказ уже отменён');
    expect((await getOrder()).status_history).toHaveLength(finalOrder.status_history.length);
  } finally {
    if (id !== undefined && !cancelled) await page.request.post(`/api/admin/orders/${id}/cancel`, { headers: admin, data: { reason: 'Order lifecycle cleanup' } });
    await page.request.delete('/api/cart' + query, { headers: customer });
    await page.request.delete(`/api/admin/products/${product.id}`, { headers: admin });
  }
});
