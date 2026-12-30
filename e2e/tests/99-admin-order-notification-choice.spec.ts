import { confirmOrderCancellation, openOrderPane, openOrderCancellation } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('admin notification checkbox controls confirmation, status changes and cancellation', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(180000);
  const login = async (phone: string) => {
    const response = await page.request.post('/api/auth/login', { data: { login: phone, password: 'StrongPassword123' } });
    expect(response.status()).toBe(200);
    return (await response.json()).access_token as string;
  };
  const token = await login('+79990000001'), headers = { Authorization: `Bearer ${token}` };
  const customer = { Authorization: `Bearer ${await login('+79990000003')}` };
  const store = (await (await page.request.get('/api/delivery/pickup-points')).json()).items[0];
  const category = (await (await page.request.get('/api/categories')).json()).items[0];
  const suffix = Date.now();
  const created = await page.request.post('/api/admin/products', { headers, data: {
    name: `Order action availability ${suffix}`, slug: `order-action-availability-${suffix}`, category_id: category.id,
    price: '5000', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 10, low_stock_threshold: 0,
  } });
  expect(created.status()).toBe(201);
  const product = await created.json();
  let activeOrderId: number | undefined;
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
  const createOrder = async () => {
    expect((await (await page.request.get(`/api/cart?store_id=${store.id}`, { headers: customer })).json()).items).toHaveLength(0);
    expect((await page.request.post(`/api/cart/items?store_id=${store.id}`, { headers: customer, data: { product_id: product.id, quantity: 1 } })).status()).toBe(201);
    const response = await page.request.post(`/api/orders?store_id=${store.id}`, { headers: customer, data: {
      delivery_type: 'pickup', pickup_point_id: store.id, payment_method: 'on_delivery', customer_name: 'Проверка действий администратора', customer_phone: '+79990000003',
    } });
    expect(response.status()).toBe(201);
    const order = await response.json();
    activeOrderId = order.id;
    await page.goto(`/admin/orders/${order.id}`);
    await expect(page.getByRole('heading', { name: order.order_number, exact: true })).toBeVisible();
    await openOrderPane(page, 'Статус');
    return order;
  };
  const notificationCount = async () => {
    const response = await page.request.get('/api/notifications', { headers: customer });
    expect(response.status()).toBe(200);
    return (await response.json()).total as number;
  };
  try {
    expect((await page.request.patch(`/api/admin/products/${product.id}/stores/${store.id}`, { headers, data: { stock_quantity: 10, price: '5000' } })).status()).toBe(200);
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const firstNotifies of [true, false]) {
        const order = await createOrder();
        const checkbox = page.getByRole('checkbox', { name: 'Уведомить клиента', exact: true });
        await expect(checkbox).toBeChecked();
        const initialCount = await notificationCount();
        const perform = async (operation: 'confirm' | 'status' | 'cancel', notify: boolean, status?: string) => {
          await expect(checkbox).toBeEnabled();
          if (notify) await checkbox.check(); else await checkbox.uncheck();
          const statusInput = page.locator('select[name=status]').filter({ visible: true });
          await expect(statusInput).toHaveCount(1);
          if (status) await statusInput.selectOption(status);
          if (operation === 'cancel') await openOrderCancellation(page);
          const before = await notificationCount();
          const response = page.waitForResponse(r => r.request().method() === (operation === 'status' ? 'PATCH' : 'POST') && new URL(r.url()).pathname === `/api/admin/orders/${order.id}/${operation}`);
          const name = { confirm: 'Подтвердить', status: 'Сменить статус', cancel: 'Отменить заказ' }[operation];
          await page.getByRole('button', { name, exact: true }).click();
          if (operation === 'cancel') await confirmOrderCancellation(page, notify);
          const result = await response;
          expect(result.status()).toBe(200);
          expect(result.request().postDataJSON().notify_customer).toBe(notify);
          if (operation === 'cancel') {
            await expect(page.getByRole('region', { name: 'Причина отмены' })).toContainText('Магазин отменил заказ');
            await expect(page.locator('select[name=status]')).toHaveCount(0);
          } else {
            await expect(statusInput).toHaveValue(status ?? 'confirmed');
            await expect(page.locator('select[name=status]')).toHaveCount(1);
          }
          await expect.poll(notificationCount).toBe(before + (notify ? 1 : 0));
        };
        await perform('confirm', firstNotifies);
        await perform('status', !firstNotifies, 'assembling');
        if (firstNotifies) await perform('status', true, 'assembled');
        await perform('cancel', !firstNotifies);
        activeOrderId = undefined;
        expect(await notificationCount()).toBe(initialCount + 2);
        await expect(checkbox).toHaveCount(0);
        await page.waitForLoadState('networkidle');
        await page.reload();
        await openOrderPane(page, 'Статус');
        await expect(checkbox).toHaveCount(0);
        await expect(page.locator('.shift-order button').filter({ hasText: 'Отменить заказ' })).toHaveCount(0);
        expect(await notificationCount()).toBe(initialCount + 2);
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(page.getByRole('heading', { name: order.order_number, exact: true })).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: testInfo.outputPath(`notification-choice-${width}-${firstNotifies}.png`), fullPage: true });
        await page.waitForLoadState('networkidle');
      }
    }
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    if (activeOrderId !== undefined) await page.request.post(`/api/admin/orders/${activeOrderId}/cancel`, { headers, data: { reason: 'Order controls cleanup' } });
    const cart = await (await page.request.get(`/api/cart?store_id=${store.id}`, { headers: customer })).json();
    for (const item of cart.items.filter((item: { product_id: number }) => item.product_id === product.id)) {
      expect((await page.request.delete(`/api/cart/items/${item.id}?store_id=${store.id}`, { headers: customer })).status()).toBe(200);
    }
    expect((await page.request.delete(`/api/admin/products/${product.id}`, { headers })).status()).toBe(200);
  }
});
