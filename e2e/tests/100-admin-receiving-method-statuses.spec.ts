import { openOrderPane } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('admin status choices match pickup and delivery workflows', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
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
  let addressId: number | undefined;
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
  const createOrder = async (deliveryType: 'pickup' | 'delivery') => {
    expect((await (await page.request.get(`/api/cart?store_id=${store.id}`, { headers: customer })).json()).items).toHaveLength(0);
    expect((await page.request.post(`/api/cart/items?store_id=${store.id}`, { headers: customer, data: { product_id: product.id, quantity: 1 } })).status()).toBe(201);
    const response = await page.request.post(`/api/orders?store_id=${store.id}`, { headers: customer, data: {
      delivery_type: deliveryType, ...(deliveryType === 'pickup' ? { pickup_point_id: store.id } : { address_id: addressId }), delivery_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10), payment_method: 'on_delivery', customer_name: 'Проверка действий администратора', customer_phone: '+79990000003',
    } });
    expect(response.status()).toBe(201);
    const order = await response.json();
    activeOrderId = order.id;
    await page.waitForLoadState('networkidle');
    await page.goto(`/admin/orders/${order.id}`);
    await expect(page.getByRole('heading', { name: order.order_number, exact: true })).toBeVisible();
    return order;
  };
  try {
    expect((await page.request.patch(`/api/admin/products/${product.id}/stores/${store.id}`, { headers, data: { stock_quantity: 10, price: '5000' } })).status()).toBe(200);
    const address = await page.request.post('/api/profile/addresses', { headers: customer, data: {
      title: `Receiving method ${suffix}`, city: store.city, street: 'Контрольная', house: '125',
    } });
    expect(address.status()).toBe(201);
    addressId = (await address.json()).id;
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const deliveryType of ['pickup', 'delivery'] as const) {
        const order = await createOrder(deliveryType);
        await openOrderPane(page, 'Статус');
        const select = page.locator('.shift-order select[name=status]:visible');
        const update = async (status: string) => {
          await select.selectOption(status);
          const response = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/admin/orders/${order.id}/status`);
          const handoff = ['completed', 'delivered'].includes(status);
          const ready = status === 'ready_for_pickup';
          const quick = handoff ? deliveryType === 'pickup' ? 'Выдать заказ' : 'Заказ доставлен' : 'Готов к выдаче';
          const trigger = page.getByRole('button', { name: width === 390 && (handoff || ready) ? quick : 'Сменить статус', exact: true });
          await trigger.click();
          if (handoff || ready) {
            const dialog = page.getByRole('dialog');
            await expect(dialog).toContainText(order.order_number);
            if (handoff) {
              await expect(dialog).toContainText('Получите от покупателя');
              await dialog.getByRole('button', { name: 'Отмена' }).click();
              const stored = await (await page.request.get(`/api/admin/orders/${order.id}`, { headers })).json();
              expect(stored.status).toBe(deliveryType === 'pickup' ? 'ready_for_pickup' : 'delivering');
              expect(stored.payment_status).not.toBe('paid');
              await trigger.click();
            } else await expect(dialog).toContainText('заказ можно забрать');
            await dialog.getByRole('button', { name: 'Подтвердить' }).click();
          }
          expect((await response).status()).toBe(200);
          const change = page.getByRole('button', { name: 'Сменить статус', exact: true });
          if (status === 'completed') {
            await expect(select).toHaveCount(0);
            await expect(change).toHaveCount(0);
            await expect(page.getByText('Выполнен', { exact: true }).filter({ visible: true }).first()).toBeVisible();
          } else {
            await expect(select).toHaveValue(status);
            await expect(change).toBeDisabled();
          }
        };
        const confirmed = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/admin/orders/${order.id}/confirm`);
        await page.getByRole('button', { name: 'Подтвердить', exact: true }).click();
        expect((await confirmed).status()).toBe(200);
        await expect(select).toHaveValue('confirmed');
        await update('assembling');
        await expect(select.locator('option[value=delivering]')).toHaveCount(deliveryType === 'pickup' ? 0 : 1);
        await update('assembled');
        await openOrderPane(page, 'Клиент');
        const comments = page.locator('.shift-order form:visible').filter({ has: page.locator('[name=internal_comment]') });
        const internalComment = `Контроль сохранения ${deliveryType} ${width}`;
        const readOnlyComments = async () => {
          const section = page.locator('.shift-order section[data-visible]').filter({ has: page.getByRole('heading', { name: 'Комментарии', exact: true }) });
          await expect(section).toContainText(internalComment);
          await expect(section.locator('textarea, button, input')).toHaveCount(0);
        };
        await expect(comments.locator('[name=internal_comment]')).toBeEditable();
        await comments.locator('[name=internal_comment]').fill(internalComment);
        const saved = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/admin/orders/${order.id}`);
        const save = comments.getByRole('button', { name: 'Сохранить', exact: true });
        await expect(save).toBeEnabled();
        const bounds = await save.boundingBox();
        expect(bounds).toBeTruthy();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
        await save.click();
        expect((await saved).status()).toBe(200);
        await expect(comments.getByRole('button', { name: 'Сохранить', exact: true })).toBeDisabled();
        await expect(page.getByText('Комментарии сохранены.', { exact: true })).toHaveCount(0);
        await openOrderPane(page, 'Статус');
        await expect(select.locator('option[value=delivering]')).toHaveCount(deliveryType === 'pickup' ? 0 : 1);
        await expect(select.locator('option[value=ready_for_pickup]')).toHaveCount(deliveryType === 'pickup' ? 1 : 0);
        if (deliveryType === 'pickup') {
          await update('ready_for_pickup');
          await update('completed');
        } else {
          await update('delivering');
          await openOrderPane(page, 'Клиент');
          await readOnlyComments();
          await openOrderPane(page, 'Статус');
          await update('delivered');
        }
        activeOrderId = undefined;
        await page.waitForLoadState('networkidle');
        await page.reload();
        await openOrderPane(page, 'Статус');
        if (deliveryType === 'pickup') await expect(select).toHaveCount(0);
        else await expect(select).toHaveValue('delivered');
        await expect(page.getByText('Оплачен', { exact: true }).filter({ visible: true })).toBeVisible();
        const stored = await (await page.request.get(`/api/admin/orders/${order.id}`, { headers })).json();
        expect(stored.delivery_type).toBe(deliveryType);
        expect(stored.status).toBe(deliveryType === 'pickup' ? 'completed' : 'delivered');
        expect(stored.payment_status).toBe('paid');
        expect(stored.internal_comment).toBe(internalComment);
        await openOrderPane(page, 'Клиент');
        await readOnlyComments();
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(page.getByRole('heading', { name: order.order_number, exact: true })).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: testInfo.outputPath(`receiving-${deliveryType}-${width}.png`), fullPage: true });
        await page.waitForLoadState('networkidle');
      }
    }
    const cancelledOrder = await createOrder('pickup');
    expect((await page.request.post(`/api/admin/orders/${cancelledOrder.id}/cancel`, { headers, data: { reason: 'Проверка закрытых комментариев' } })).status()).toBe(200);
    activeOrderId = undefined;
    await page.waitForLoadState('networkidle');
    await page.reload();
    await expect(page.getByRole('region', { name: 'Причина отмены' })).toContainText('Проверка закрытых комментариев');
    await openOrderPane(page, 'Клиент');
    await expect(page.locator('.shift-order [name=internal_comment]')).toHaveCount(0);
    await expect(page.getByRole('main').getByText('Комментариев нет', { exact: true })).toBeVisible();
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    if (activeOrderId !== undefined) await page.request.post(`/api/admin/orders/${activeOrderId}/cancel`, { headers, data: { reason: 'Order controls cleanup' } });
    const cart = await (await page.request.get(`/api/cart?store_id=${store.id}`, { headers: customer })).json();
    for (const item of cart.items.filter((item: { product_id: number }) => item.product_id === product.id)) {
      expect((await page.request.delete(`/api/cart/items/${item.id}?store_id=${store.id}`, { headers: customer })).status()).toBe(200);
    }
    expect((await page.request.delete(`/api/admin/products/${product.id}`, { headers })).status()).toBe(200);
    if (addressId !== undefined) expect((await page.request.delete(`/api/profile/addresses/${addressId}`, { headers: customer })).status()).toBe(200);
  }
});
