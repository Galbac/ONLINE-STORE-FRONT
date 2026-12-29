import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('zone form requires its amounts and saved zone minimum/free threshold govern checkout and the admin order', async ({ page, regularPriceCategoryId, context, baseURL, consoleErrors }) => {
  test.setTimeout(60000);
  const login = async (phone: string) => {
    const response = await page.request.post('/api/auth/login', { data: { login: phone, password: 'StrongPassword123' } });
    expect(response.status()).toBe(200);
    return (await response.json()).access_token as string;
  };
  const adminToken = await login('+79990000001'), customerToken = await login('+79990000003');
  const admin = { Authorization: `Bearer ${adminToken}` }, customer = { Authorization: `Bearer ${customerToken}` };
  const store = (await (await page.request.get('/api/delivery/pickup-points')).json()).items[0];
  await context.addCookies([
    { name: 'access_token', value: customerToken, url: new URL(baseURL!).origin },
    { name: 'admin_access_token', value: adminToken, url: new URL(baseURL!).origin },
    { name: 'current_store_id', value: String(store.id), url: new URL(baseURL!).origin },
  ]);
  await context.addInitScript(({ customerToken, adminToken, store }) => {
    localStorage.setItem('access_token', customerToken);
    sessionStorage.setItem('admin_access_token', adminToken);
    localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, { customerToken, adminToken, store });
  const suffix = Date.now(), city = `ГородСвязки${suffix}`;
  let zoneId: number | undefined, productId: number | undefined, addressId: number | undefined, orderId: number | undefined;
  try {
    await page.goto('/admin/delivery/zones');
    const expand = page.getByRole('button', { name: 'Создание зоны' });
    if (await expand.isVisible()) {
      await expand.click();
      await expect(expand).toHaveAttribute('aria-expanded', 'true');
    }
    const form = page.locator('main form').filter({ has: page.locator('[name=name]') }).first();
    await form.locator('[name=name]').fill(`Zone checkout ${suffix}`);
    await form.locator('[name=city]').fill(city);
    for (const name of ['delivery_price', 'min_order_amount']) {
      expect(await form.locator(`[name=${name}]`).evaluate(element => (element as HTMLInputElement).required)).toBe(true);
    }
    let createAttempts = 0;
    page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/admin/delivery/zones') createAttempts++; });
    await form.getByRole('button', { name: 'Создать', exact: true }).click();
    expect(createAttempts).toBe(0);
    await form.locator('[name=delivery_price]').fill('37.25');
    await form.getByRole('button', { name: 'Создать', exact: true }).click();
    expect(createAttempts).toBe(0);
    await form.locator('[name=min_order_amount]').fill('2000');
    await form.locator('[name=free_delivery_from]').fill('2500');
    const zoneCreated = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/admin/delivery/zones');
    await form.getByRole('button', { name: 'Создать', exact: true }).click();
    const response = await zoneCreated;
    expect(response.status()).toBe(201);
    zoneId = (await response.json()).id;
    const address = await page.request.post('/api/profile/addresses', { headers: customer, data: { title: `Zone checkout ${suffix}`, city, street: 'Контрольная', house: '1', is_default: false } });
    expect(address.status()).toBe(201);
    addressId = (await address.json()).id;
    const product = await page.request.post('/api/admin/products', { headers: admin, data: { name: `Zone checkout ${suffix}`, slug: `zone-checkout-${suffix}`, category_id: regularPriceCategoryId, price: '1500', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 10, low_stock_threshold: 0 } });
    expect(product.status()).toBe(201);
    productId = (await product.json()).id;
    expect((await page.request.patch(`/api/admin/products/${productId}/stores/${store.id}`, { headers: admin, data: { stock_quantity: 10, price: '1500' } })).status()).toBe(200);
    expect((await (await page.request.get(`/api/cart?store_id=${store.id}`, { headers: customer })).json()).items).toHaveLength(0);
    expect((await page.request.post(`/api/cart/items?store_id=${store.id}`, { headers: customer, data: { product_id: productId, quantity: 1 } })).status()).toBe(201);
    await page.goto('/cart');
    await expect(page.getByRole('region', { name: 'Сводка заказа', exact: true }).getByText('Уточним при оформлении', { exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.goto('/checkout');
    const addresses = page.getByRole('combobox', { name: 'Выберите адрес доставки', exact: true });
    const rejectedQuote = page.waitForResponse(response => new URL(response.url()).pathname === '/api/delivery/calculate' && response.request().postDataJSON().address_id === addressId);
    await addresses.selectOption(String(addressId));
    expect((await rejectedQuote).status()).toBe(400);
    await expect(page.getByRole('status').filter({ hasText: 'Минимальная сумма заказа — 2 000 ₽' })).toBeVisible();
    const bill = page.locator('#checkout-step-6'), submit = bill.getByRole('button', { name: 'Создать заказ', exact: true });
    await expect(bill.getByRole('button', { name: /Минимум 2\s000 ₽/ })).toBeDisabled();
    await expect(bill).toContainText('Не хватает 500 ₽');
    await page.getByRole('textbox', { name: 'Имя', exact: true }).fill('Проверка условий зоны');
    expect((await (await page.request.get(`/api/cart?store_id=${store.id}`, { headers: customer })).json()).items).toHaveLength(1);
    expect((await page.request.patch(`/api/admin/delivery/zones/${zoneId}`, { headers: admin, data: { min_order_amount: '1000', free_delivery_from: '1000' } })).status()).toBe(200);
    const quote = page.waitForResponse(response => new URL(response.url()).pathname === '/api/delivery/calculate');
    await page.getByRole('button', { name: 'Повторить расчёт', exact: true }).click();
    const calculation = await (await quote).json();
    expect(Number(calculation.delivery_price)).toBe(0);
    expect(Number(calculation.free_delivery_from)).toBe(1000);
    await expect(submit).toBeEnabled();
    await expect(bill.getByText('Бесплатно', { exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Имя', exact: true })).toHaveValue('Проверка условий зоны');
    await page.getByRole('button', { name: /^При получении/ }).click();
    await page.getByRole('button', { name: 'Следующий месяц', exact: true }).click();
    await page.getByRole('button', { name: '1', exact: true }).click();
    await page.locator('button:not([disabled])').filter({ hasText: /\d{2}:\d{2}\s*[–-]\s*\d{2}:\d{2}/ }).first().click();
    const placed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/orders' && response.request().method() === 'POST').then(async response => ({ status: response.status(), data: await response.json() }));
    await submit.click();
    const order = await placed;
    expect(order.status).toBe(201);
    orderId = order.data.id;
    expect(Number(order.data.delivery_price)).toBe(0);
    expect(Number(order.data.final_price)).toBe(1500);
    await page.waitForURL('**/checkout/success?*');
    const detail = await (await page.request.get(`/api/admin/orders/${orderId}`, { headers: admin })).json();
    expect(Number(detail.delivery_price)).toBe(0);
    expect(Number(detail.final_price)).toBe(1500);
    await page.goto(`/admin/orders/${orderId}`);
    const amounts = page.getByRole('heading', { name: 'Суммы', exact: true }).locator('..');
    await expect(amounts.getByText('Доставка', { exact: true }).locator('..')).toContainText('0 ₽');
    await expect(amounts.getByText('Итого', { exact: true }).locator('..')).toContainText('1 500 ₽');
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    if (orderId !== undefined) expect((await page.request.post(`/api/admin/orders/${orderId}/cancel`, { headers: admin, data: { reason: 'Zone checkout audit cleanup' } })).status()).toBe(200);
    if (productId !== undefined) {
      const cart = await (await page.request.get(`/api/cart?store_id=${store.id}`, { headers: customer })).json();
      for (const item of cart.items.filter((item: { product_id: number }) => item.product_id === productId)) expect((await page.request.delete(`/api/cart/items/${item.id}?store_id=${store.id}`, { headers: customer })).status()).toBe(200);
      expect((await page.request.delete(`/api/admin/products/${productId}`, { headers: admin })).status()).toBe(200);
    }
    if (addressId !== undefined) expect((await page.request.delete(`/api/profile/addresses/${addressId}`, { headers: customer })).status()).toBe(200);
    if (zoneId !== undefined) expect((await page.request.delete(`/api/admin/delivery/zones/${zoneId}`, { headers: admin })).status()).toBe(200);
  }
});
