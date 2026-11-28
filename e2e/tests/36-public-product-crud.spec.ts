import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('product creation, store price, stock and deletion appear on a refreshed server-rendered home page', async ({ page, context, baseURL, consoleErrors }) => {
  const admin = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(admin.status()).toBe(200);
  const headers = { Authorization: `Bearer ${(await admin.json()).access_token}` };
  const customer = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(customer.status()).toBe(200);
  const token = (await customer.json()).access_token;
  const store = (await (await page.request.get('/api/delivery/pickup-points')).json()).items[0];
  const category = (await (await page.request.get('/api/categories')).json()).items[0];
  await context.addCookies([
    { name: 'access_token', value: token, url: new URL(baseURL!).origin },
    { name: 'current_store_id', value: String(store.id), url: new URL(baseURL!).origin },
  ]);
  await context.addInitScript(({ token, store }) => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, { token, store });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Новинки каталога', exact: true })).toBeVisible();
  const suffix = Date.now();
  const name = `Public product CRUD ${suffix}`;
  let productId: number | undefined, deleted = false;
  const cards = page.locator('article').filter({ has: page.getByRole('link', { name, exact: true }) });
  const currentPrice = async (price: number) => {
    const response = await page.request.get(`/api/products/new?limit=8&in_stock=true&store_id=${store.id}`);
    expect(response.status()).toBe(200);
    const item = (await response.json()).items.find((item: { id: number }) => item.id === productId);
    expect(item, 'The new-products API must include the saved available product').toBeDefined();
    expect(Number(item.price)).toBe(price);
    await page.reload();
    await expect(cards.first()).toBeVisible();
    const formatted = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(price).replace(/\s/g, '');
    await expect.poll(async () => {
      const text = await cards.allTextContents();
      return text.length > 0 && text.every(value => value.replace(/\s/g, '').includes(formatted));
    }).toBe(true);
  };
  try {
    const created = await page.request.post('/api/admin/products', { headers, data: {
      name, slug: `public-product-crud-${suffix}`, category_id: category.id,
      price: '103.27', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1,
      stock_quantity: 5, low_stock_threshold: 0,
    } });
    expect(created.status()).toBe(201);
    productId = (await created.json()).id;
    expect((await page.request.patch(`/api/admin/products/${productId}/stores/${store.id}`, { headers, data: { stock_quantity: 5, price: '103.27' } })).status()).toBe(200);
    await currentPrice(103.27);
    expect((await page.request.patch(`/api/admin/products/${productId}/stores/${store.id}`, { headers, data: { price: '2023.49' } })).status()).toBe(200);
    await currentPrice(2023.49);
    expect((await page.request.patch(`/api/admin/products/${productId}/stores/${store.id}`, { headers, data: { stock_quantity: 0 } })).status()).toBe(200);
    await page.reload();
    await expect(cards).toHaveCount(0);
    expect((await page.request.patch(`/api/admin/products/${productId}/stores/${store.id}`, { headers, data: { stock_quantity: 5 } })).status()).toBe(200);
    await currentPrice(2023.49);
    const removed = await page.request.delete(`/api/admin/products/${productId}`, { headers });
    expect([200, 204]).toContain(removed.status());
    deleted = true;
    await page.reload();
    await expect(cards).toHaveCount(0);
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    if (productId && !deleted) expect([200, 204]).toContain((await page.request.delete(`/api/admin/products/${productId}`, { headers })).status());
  }
});
