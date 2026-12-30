import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('checkout shows a same-price substitution made on another device before commit', async ({ customer }, testInfo) => {
  test.setTimeout(75_000);
  const { page, storeId, headers } = customer;
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const auth = await login.json();
  const admin = { Authorization: 'Bearer ' + auth.access_token };
  const categories = await page.request.get('/api/categories');
  expect(categories.status()).toBe(200);
  const categoryId = (await categories.json()).items[0].id;
  const suffix = Date.now();
  const cart = '/api/cart?store_id=' + storeId;
  const ids: number[] = [];
  const add = async (id: number) => {
    const result = await page.request.post('/api/cart/items?store_id=' + storeId, {
      headers, data: { product_id: id, quantity: 1 },
    });
    expect(result.status()).toBe(201);
  };
  try {
    for (const name of ['Печенье', 'Шоколад']) {
      const created = await page.request.post('/api/admin/products', { headers: admin, data: {
        name: `${name} ${suffix}`, slug: `swap-${suffix}-${ids.length}`, category_id: categoryId,
        price: '5000', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 3, low_stock_threshold: 0,
      } });
      expect(created.status()).toBe(201);
      const { id } = await created.json();
      ids.push(id);
      const stock = await page.request.patch(`/api/admin/products/${id}/stores/${storeId}`, {
        headers: admin, data: { stock_quantity: 3, price: '5000' },
      });
      expect(stock.status()).toBe(200);
    }
    await page.request.delete(cart, { headers });
    await add(ids[0]!);
    const original = await (await page.request.get(cart, { headers })).json();
    let posts = 0;
    await page.route(url => url.pathname === '/api/orders', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      posts++;
      expect(route.request().postDataJSON().expected_items).toEqual([
        { product_id: ids[0], quantity: original.items[0].quantity },
      ]);
      await add(ids[1]!);
      const removed = await page.request.delete(`/api/cart/items/${original.items[0].id}?store_id=${storeId}`, { headers });
      expect(removed.status()).toBe(200);
      await route.continue();
    });
    await page.goto('/checkout');
    await page.getByRole('button', { name: /^Самовывоз/ }).click();
    await page.getByRole('button', { name: /^При получении/ }).click();
    await page.getByRole('button', { name: 'Следующий месяц', exact: true }).click();
    await page.getByRole('button', { name: '1', exact: true }).click();
    await page.locator('button:not([disabled])').filter({ hasText: /\d{2}:\d{2}\s*[–-]\s*\d{2}:\d{2}/ }).first().click();
    const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Создать заказ', exact: true }).click();
    const rejected = await response;
    expect(rejected.status()).toBe(409);
    expect(await rejected.json()).toMatchObject({ code: 'CART_ITEMS_CHANGED' });
    const alert = page.getByRole('alert').filter({ hasText: 'Корзина изменилась. Заказ не создан.' });
    await expect(alert).toBeInViewport();
    await expect(alert).toContainText('Убрано · Печенье');
    await expect(alert).toContainText('Добавлено · Шоколад');
    const next = await (await page.request.get(cart, { headers })).json();
    expect(next.final_price).toBe(original.final_price);
    expect(next.items).toMatchObject([{ product_id: ids[1] }]);
    expect(posts).toBe(1);
    await page.screenshot({ path: testInfo.outputPath('cart-swap.png') });
  } finally {
    await page.request.delete(cart, { headers });
    for (const id of ids) await page.request.delete(`/api/admin/products/${id}`, { headers: admin });
    await page.request.post('/api/auth/logout', { headers: admin, data: { refresh_token: auth.refresh_token } });
  }
});
