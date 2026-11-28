import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('saved base product names and prices replace warmed favorite and cart values after reload', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(120_000);
  const login = async (phone: string) => {
    const response = await page.request.post('/api/auth/login', { data: { login: phone, password: 'StrongPassword123' } });
    expect(response.status()).toBe(200);
    return (await response.json()).access_token as string;
  };
  const admin = await login('+79990000001');
  const customer = await login('+79990000003');
  const adminHeaders = { Authorization: `Bearer ${admin}` };
  const store = (await (await page.request.get('/api/delivery/pickup-points')).json()).items[0];
  const category = (await (await page.request.get('/api/categories')).json()).items[0];
  const headers = { Authorization: `Bearer ${customer}`, 'X-Store-Id': String(store.id) };
  await context.addCookies([
    { name: 'access_token', value: customer, url: new URL(baseURL!).origin },
    { name: 'current_store_id', value: String(store.id), url: new URL(baseURL!).origin },
  ]);
  await context.addInitScript(({ token, store }) => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, { token: customer, store });
  const suffix = Date.now();
  let name = `Audit fresh product ${suffix}`, price = 100;
  const created = await page.request.post('/api/admin/products', { headers: adminHeaders, data: {
    name, slug: `audit-fresh-product-${suffix}`, category_id: category.id, price,
    unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 20, low_stock_threshold: 5,
  } });
  expect(created.status()).toBe(201);
  const id = (await created.json()).id as number;
  let itemId: number | undefined;
  try {
    expect((await page.request.patch(`/api/admin/products/${id}/stores/${store.id}`, { headers: adminHeaders, data: { stock_quantity: 20, price: null } })).status()).toBe(200);
    expect((await page.request.post(`/api/favorites/${id}`, { headers })).status()).toBe(201);
    const added = await page.request.post('/api/cart/items', { headers, data: { product_id: id, quantity: 1 } });
    expect(added.status()).toBe(201);
    itemId = (await added.json()).cart.items.find((item: { product_id: number }) => item.product_id === id).id as number;
    const verify = async (width: number, stage: string) => {
      const favorites = await page.request.get('/api/favorites?limit=100', { headers });
      expect(favorites.status()).toBe(200);
      const favorite = (await favorites.json()).items.find((item: { id: number }) => item.id === id);
      expect(favorite.name).toBe(name);
      expect(Number(favorite.price)).toBe(price);
      const cartResponse = await page.request.get('/api/cart', { headers });
      expect(cartResponse.status()).toBe(200);
      const cart = await cartResponse.json();
      const item = cart.items.find((item: { product_id: number }) => item.product_id === id);
      expect(item.name).toBe(name);
      expect(Number(item.price)).toBe(price);
      expect(Number(item.final_price)).toBe(price);
      const summary = await page.request.get('/api/cart/summary', { headers });
      expect(summary.status()).toBe(200);
      expect(Number((await summary.json()).final_price)).toBe(Number(cart.final_price));
      for (const route of ['/profile/favorites', '/cart']) {
        await page.goto(route);
        const label = route === '/cart' ? `Удалить ${name} из корзины` : `Убрать ${name} из избранного`;
        const card = page.locator('article').filter({ has: page.getByRole('button', { name: label, exact: true }) });
        await expect(card).toBeVisible();
        await expect(card).toContainText(name);
        await expect(card).toContainText(new RegExp(`${price}\\s*₽`));
        await page.waitForLoadState('networkidle');
        await page.reload();
        await expect(card).toContainText(name);
        await expect(card).toContainText(new RegExp(`${price}\\s*₽`));
        await page.waitForLoadState('networkidle');
        await page.screenshot({ path: testInfo.outputPath(`${width}-${stage}-${route === '/cart' ? 'cart' : 'favorites'}.png`), fullPage: true, scale: 'css', animations: 'disabled' });
      }
    };
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await verify(width, 'warm');
      name += ` ${width}`;
      price += 75;
      expect((await page.request.patch(`/api/admin/products/${id}`, { headers: adminHeaders, data: { name, price } })).status()).toBe(200);
      await verify(width, 'updated');
    }
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    if (itemId !== undefined) expect((await page.request.delete(`/api/cart/items/${itemId}`, { headers })).status()).toBe(200);
    expect((await page.request.delete(`/api/favorites/${id}`, { headers })).status()).toBe(200);
    expect((await page.request.delete(`/api/admin/products/${id}`, { headers: adminHeaders })).status()).toBe(200);
  }
});
