import { confirmOrderCancellation, openOrderPane, openOrderCancellation } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('admin order controls follow actual transitions and prevent repeated terminal actions', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(120000);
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
  try {
    expect((await page.request.patch(`/api/admin/products/${product.id}/stores/${store.id}`, { headers, data: { stock_quantity: 10, price: '5000' } })).status()).toBe(200);
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      const order = await createOrder();
      const confirm = page.locator('.shift-order:visible .shift-actions button').filter({ hasText: /^Подтвердить$/ });
      const cancel = page.getByRole('button', { name: 'Отменить заказ', exact: true });
      const change = page.getByRole('button', { name: 'Сменить статус', exact: true });
      await expect(confirm).toBeVisible();
      await expect(confirm).toBeEnabled();
      await openOrderCancellation(page);
      await expect(cancel).toBeEnabled();
      await expect(change).toBeDisabled();
      const update = async (status: string) => {
        await page.locator('.shift-order:visible select[name=status]:visible').selectOption(status);
        await expect(change).toBeEnabled();
        const response = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/admin/orders/${order.id}/status`);
        await change.click();
        if (status === 'completed') {
          const dialog = page.getByRole('dialog');
          await expect(dialog).toContainText(order.order_number);
          await expect(dialog).toContainText('Получите от покупателя');
          await dialog.getByRole('button', { name: 'Подтвердить' }).click();
        }
        expect((await response).status()).toBe(200);
        if (status === 'completed') {
          await expect(change).toHaveCount(0);
          await expect(page.locator('.shift-order select[name=status]')).toHaveCount(0);
          await expect(page.getByText('Выполнен', { exact: true }).filter({ visible: true }).first()).toBeVisible();
        } else {
          await expect(change).toBeDisabled();
          await expect(page.locator('.shift-order:visible select[name=status]:visible')).toHaveValue(status);
        }
      };
      await update('awaiting_confirmation');
      await expect(confirm).toBeEnabled();
      const confirmed = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/admin/orders/${order.id}/confirm`);
      await confirm.click();
      expect((await confirmed).status()).toBe(200);
      await expect(confirm).toBeDisabled();
      if (width < 768) await expect(confirm).toBeHidden();
      for (const status of ['assembling', 'assembled', 'completed']) await update(status);
      activeOrderId = undefined;
      await page.waitForLoadState('networkidle');
      await page.reload();
      await openOrderPane(page, 'Статус');
      await expect(confirm).toBeDisabled();
      if (width < 768) await expect(confirm).toBeHidden();
      await expect(page.locator('.shift-order button').filter({ hasText: 'Отменить заказ' })).toHaveCount(0);
      await expect(change).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'История статусов' })).toBeVisible();
      const before = await (await page.request.get(`/api/admin/orders/${order.id}`, { headers })).json();
      const repeated = await page.request.patch(`/api/admin/orders/${order.id}/status`, { headers, data: { status: 'completed' } });
      expect(repeated.status()).toBe(200);
      const after = await (await page.request.get(`/api/admin/orders/${order.id}`, { headers })).json();
      expect(after.status_history).toEqual(before.status_history);
      expect(after.sync_status).toBe(before.sync_status);
      await page.screenshot({ path: testInfo.outputPath(`completed-controls-${width}.png`), fullPage: true });
      const cancelled = await createOrder();
      await openOrderCancellation(page);
      await page.locator('.shift-order details[open] textarea[name=reason]').fill('Нет товара для замены');
      const cancelledResponse = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/admin/orders/${cancelled.id}/cancel`);
      await cancel.click();
      await confirmOrderCancellation(page);
      expect((await cancelledResponse).status()).toBe(200);
      const notice = page.getByRole('region', { name: 'Причина отмены' });
      await expect(notice).toContainText('Магазин отменил заказ');
      await expect(notice).toContainText('Нет товара для замены');
      await expect(notice.locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-/);
      activeOrderId = undefined;
      await page.waitForLoadState('networkidle');
      await page.reload();
      await openOrderPane(page, 'Статус');
      await expect(confirm).toBeDisabled();
      if (width < 768) await expect(confirm).toBeHidden();
      await expect(page.locator('.shift-order button').filter({ hasText: 'Отменить заказ' })).toHaveCount(0);
      await expect(change).toHaveCount(0);
      await expect(page.locator('.shift-order select[name=status]')).toHaveCount(0);
      await expect(notice).toContainText('Нет товара для замены');
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(notice).toBeInViewport({ ratio: 1 });
      await expect(page.getByText('Оплата не требуется', { exact: true }).filter({ visible: true })).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`cancelled-controls-${width}.png`), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await page.waitForLoadState('networkidle');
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
