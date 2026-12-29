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

test('selected receiving date and interval survive checkout, reload and customer/admin detail views at every viewport', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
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
  const suffix = Date.now();
  const created = await page.request.post('/api/admin/products', { headers: admin, data: { name: `Receiving interval ${suffix}`, slug: `receiving-interval-${suffix}`, category_id: category.id, price: '5000', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 10, low_stock_threshold: 0 } });
  expect(created.status()).toBe(201);
  const product = await created.json();
  cleanup = { productId: product.id, storeId: store.id, admin, customer };
  expect((await page.request.patch(`/api/admin/products/${product.id}/stores/${store.id}`, { headers: admin, data: { stock_quantity: 10, price: '5000' } })).status()).toBe(200);
  expect((await (await page.request.get(`/api/cart?store_id=${store.id}`, { headers: customer })).json()).items).toHaveLength(0);
  expect((await page.request.post(`/api/cart/items?store_id=${store.id}`, { headers: customer, data: { product_id: product.id, quantity: 1 } })).status()).toBe(201);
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
  await page.goto('/checkout');
  await expect(page.getByRole('button', { name: /^Самовывоз/ })).toBeVisible();
  await page.getByRole('button', { name: /^Самовывоз/ }).click();
  await page.getByRole('textbox', { name: 'Имя', exact: true }).fill('Проверка даты получения');
  await page.getByRole('button', { name: /^При получении/ }).click();
  await page.getByRole('button', { name: 'Следующий месяц', exact: true }).click();
  const [year, month] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(new Date()).split('-');
  const targetDate = new Date(Date.UTC(Number(year), Number(month), 1)).toISOString().slice(0, 10);
  const futureSlots = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/delivery/time-slots' && url.searchParams.get('delivery_type') === 'pickup' && url.searchParams.get('date') === targetDate;
  }).then(async response => {
    expect(response.status()).toBe(200);
    return response.json();
  });
  await page.getByRole('button', { name: '1', exact: true }).click();
  const intervals = await futureSlots;
  const selected = intervals.items.find((item: { available: boolean }) => item.available);
  expect(selected).toBeDefined();
  const selectedLabel = selected.label;
  await page.getByRole('button', { name: selectedLabel, exact: true }).click();
  const submit = page.locator('#checkout-step-6').getByRole('button', { name: 'Создать заказ', exact: true });
  const createOrder = (url: URL) => url.pathname === '/api/orders';
  await page.route(createOrder, route => {
    expect(route.request().method()).toBe('POST');
    return route.fulfill({ status: 409, json: {
      detail: 'Проверьте товары в корзине',
      items: [{ product_id: product.id, name: product.name, reason: 'Товар закончился', requested_quantity: 1, available_quantity: 0 }],
    } });
  }, { times: 1 });
  const rejected = page.waitForResponse(response => createOrder(new URL(response.url())) && response.request().method() === 'POST');
  await submit.click();
  const conflict = await rejected;
  expect(conflict.status()).toBe(409);
  const retryKey = await conflict.request().headerValue('Idempotency-Key');
  expect(retryKey).toBeTruthy();
  const alert = page.locator('main').getByRole('alert').filter({ hasText: product.name });
  await expect(alert).toBeFocused();
  await expect(alert).toContainText('Товар закончился');
  await expect(alert.getByRole('button', { name: /Удалить/ })).toBeVisible();
  await expect(alert.getByRole('link', { name: /Выбрать другой товар/ })).toHaveAttribute('href', '/catalog');
  await expect(page.getByRole('button', { name: 'Проверьте товары' })).toBeDisabled();
  await expect(page.getByRole('textbox', { name: 'Имя', exact: true })).toHaveValue('Проверка даты получения');
  await page.screenshot({ path: testInfo.outputPath('checkout-stock-conflict.png') });

  // После возврата на вкладку сервер снова подтверждает наличие товара.
  const refreshed = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/cart' && url.searchParams.get('fresh') === 'true';
  });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await refreshed;
  await expect(alert).toHaveCount(0);
  await expect(submit).toBeEnabled();
  const placed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/orders' && response.request().method() === 'POST').then(async response => ({ status: response.status(), data: await response.json(), request: response.request().postDataJSON(), key: await response.request().headerValue('Idempotency-Key') }));
  await submit.click();
  const result = await placed;
  expect(result.status).toBe(201);
  const orderId = result.data.id;
  cleanup.orderId = orderId;
  expect(result.key).toBe(retryKey);
  expect(result.request).toEqual(conflict.request().postDataJSON());
  expect(result.request.delivery_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(result.request.delivery_time_slot_id).toBe(selected.id);
  expect(result.request.delivery_date).toBe(intervals.date);
  await page.waitForURL('**/checkout/success?*');
  await page.waitForLoadState('networkidle');
  const customerDetail = await (await page.request.get(`/api/orders/${orderId}`, { headers: customer })).json();
  const adminDetail = await (await page.request.get(`/api/admin/orders/${orderId}`, { headers: admin })).json();
  for (const detail of [customerDetail, adminDetail]) {
    expect(detail.delivery_date).toBe(result.request.delivery_date);
    expect(detail.delivery_time_slot_id).toBe(result.request.delivery_time_slot_id);
    expect(detail.delivery_time_slot_label).toBe(selectedLabel);
  }
  const expectedDate = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', dateStyle: 'long' }).format(new Date(result.request.delivery_date));
  for (const [view, path] of [['customer', `/profile/orders/${orderId}`], ['admin', `/admin/orders/${orderId}`]] as const) {
    await page.goto(path);
    const interval = page.locator('main:visible').getByText(selectedLabel, { exact: true });
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const main = page.locator('main:visible');
      if (view === 'admin') {
        const details = main.getByRole('button', { name: 'Клиент', exact: true });
        if (await details.isVisible()) await details.click();
      }
      await expect(main.getByText(expectedDate, { exact: true })).toBeVisible();
      await expect(interval.filter({ visible: true }).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`receiving-${view}-${width}.png`), fullPage: true });
    }
    await page.waitForLoadState('networkidle');
    await page.reload();
    await expect(interval.filter({ visible: true }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
  }
  expect(consoleErrors.errors).toEqual([]);
});
