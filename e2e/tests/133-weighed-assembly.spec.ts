import { expect, test } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('pickup: check the actual weight, cash total and sale increment on repeat', async ({
  customer, regularPriceCategoryId, baseURL, context, consoleErrors,
}, testInfo) => {
  test.setTimeout(90000);
  const { page, storeId, headers: buyer } = customer;
  const api = page.request;
  const login = await api.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const { access_token: token, refresh_token } = await login.json();
  const headers = { Authorization: `Bearer ${token}` };
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(value => sessionStorage.setItem('admin_access_token', value), token);

  const cart = `/api/cart?store_id=${storeId}`;
  expect((await (await api.get(cart, { headers: buyer })).json()).items).toHaveLength(0);
  const suffix = Date.now();
  const name = `Мандарины для сборки ${suffix}`;
  const created = await api.post('/api/admin/products', { headers, data: {
    name, slug: `packed-citrus-${suffix}`, category_id: regularPriceCategoryId, price: '2674.91',
    unit: 'кг', product_type: 'weight', quantity_step: '0.1', min_quantity: '0.1', stock_quantity: 10, low_stock_threshold: 0,
  } });
  expect(created.status()).toBe(201);
  const product = await created.json();
  let orderId: number | undefined;
  try {
    expect((await api.patch(`/api/admin/products/${product.id}/stores/${storeId}`, {
      headers, data: { price: '2674.91', stock_quantity: 10 },
    })).status()).toBe(200);
    expect((await api.post(`/api/cart/items?store_id=${storeId}`, {
      headers: buyer, data: { product_id: product.id, quantity: '2.8' },
    })).status()).toBe(201);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const response = await api.post(`/api/orders?store_id=${storeId}`, { headers: buyer, data: {
      delivery_type: 'pickup', pickup_point_id: storeId, payment_method: 'on_delivery',
      delivery_date: tomorrow.toISOString().slice(0, 10), customer_name: 'Тест сборки', customer_phone: '+79990000003',
    } });
    expect(response.status()).toBe(201);
    const order = await response.json();
    orderId = order.id;
    const adminPath = `/api/admin/orders/${order.id}`;
    const readOrder = async () => (await api.get(`/api/orders/${order.id}`, { headers: buyer })).json();
    for (const action of ['confirm', 'start-assembly']) {
      expect((await api.post(`${adminPath}/${action}`, { headers, data: {} })).status()).toBe(200);
    }

    await page.goto(`/admin/orders/assembly?order=${order.id}`);
    const row = page.getByRole('article').filter({ hasText: order.order_number });
    const complete = row.getByRole('button', { name: 'Собрано', exact: true });
    const dialog = page.getByRole('dialog', { name: /Фактический вес/ });
    const weight = dialog.getByRole('textbox', { name: `Вес в кг · ${name}` });
    const review = dialog.getByRole('button', { name: 'Проверить итог' });
    await complete.click();
    await weight.fill('2,801');
    await expect(review).toBeDisabled();
    await expect(dialog.getByRole('alert')).toContainText('Не больше 2,8 кг');
    await weight.fill('2,745');
    await expect(dialog).toContainText(/К оплате при получении\s*7\s*342,63\s*₽/);
    await expect(dialog).toContainText(/Сумма уменьшилась на\s+147,12\s*₽/);
    await review.click();
    await dialog.getByRole('button', { name: 'Изменить' }).click();
    await expect(weight).toHaveValue(/2[.,]745/);
    await dialog.getByRole('button', { name: 'Отмена' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await readOrder()).toMatchObject({ status: 'assembling', final_price: '7489.75' });

    await complete.click();
    await expect(weight).toHaveValue(/2[.,]8/);
    await weight.fill('2.745');
    await review.click();
    await expect(dialog).toContainText('Примите оплату при выдаче заказа.');
    await expect(dialog).not.toContainText(/карт|возврат|резерв/);
    await page.screenshot({ path: testInfo.outputPath('review-weight.png') });
    const saved = page.waitForResponse(r => new URL(r.url()).pathname === `${adminPath}/complete-assembly`);
    await dialog.getByRole('button', { name: 'Завершить сборку' }).click();
    expect((await saved).status()).toBe(200);
    const weighed = await readOrder();
    expect(weighed).toMatchObject({ status: 'assembled', payment_status: 'unpaid', final_price: '7342.63', payment: null });
    expect(Number(weighed.items[0].quantity)).toBe(2.745);

    expect((await api.post(`${adminPath}/cancel`, { headers, data: { reason: 'Завершение проверки сборки' } })).status()).toBe(200);
    orderId = undefined;
    await page.goto(`/profile/orders/${order.id}`);
    await page.getByRole('button', { name: 'Повторить заказ', exact: true }).click();
    await expect(page.getByText(/Шаг заказа — 0,1 кг.*2,7 кг из 2,745 кг/).first()).toBeVisible();
    const repeated = await (await api.get(cart, { headers: buyer })).json();
    expect(Number(repeated.items[0].quantity)).toBe(2.7);
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    if (orderId) await api.post(`/api/admin/orders/${orderId}/cancel`, { headers, data: { reason: 'Завершение проверки сборки' } });
    await api.delete(cart, { headers: buyer });
    await api.delete(`/api/admin/products/${product.id}`, { headers });
    await api.post('/api/auth/logout', { headers, data: { refresh_token } });
  }
});
