import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const disconnected of [false, true]) {
  test('checkout recovers a committed order after losing ' + (disconnected ? 'two replies and refreshing' : 'the first reply'), async ({ customer, regularPriceCategoryId }) => {
    test.setTimeout(75_000);
    const { page, storeId, headers } = customer;
    const login = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
    expect(login.status()).toBe(200);
    const auth = await login.json();
    const admin = { Authorization: 'Bearer ' + auth.access_token };
    const suffix = Date.now();
    const created = await page.request.post('/api/admin/products', { headers: admin, data: {
      name: 'Order recovery ' + suffix, slug: 'order-recovery-' + suffix, category_id: regularPriceCategoryId,
      price: '5000', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 3, low_stock_threshold: 0,
    } });
    expect(created.status()).toBe(201);
    const product = await created.json();
    const cart = '/api/cart?store_id=' + storeId;
    const orders: number[] = [];
    const keys: (string | undefined)[] = [];
    try {
      const stock = await page.request.patch(`/api/admin/products/${product.id}/stores/${storeId}`, { headers: admin, data: { stock_quantity: 3, price: '5000' } });
      expect(stock.status()).toBe(200);
      await page.request.delete(cart, { headers });
      expect((await page.request.post('/api/cart/items?store_id=' + storeId, { headers, data: { product_id: product.id, quantity: 1 } })).status()).toBe(201);
      await page.route(url => url.pathname === '/api/orders', async route => {
        if (route.request().method() !== 'POST') return route.continue();
        keys.push(route.request().headers()['idempotency-key']);
        const response = await route.fetch();
        expect(response.status()).toBe(201);
        orders.push((await response.json()).id);
        await route.abort('failed');
      });
      await page.route(url => url.pathname === '/api/orders/submission', async route => {
        keys.push(route.request().headers()['idempotency-key']);
        if (disconnected && keys.length === 2) return route.abort('failed');
        await route.continue();
      });
      await page.goto('/checkout');
      await page.getByRole('button', { name: /^Самовывоз/ }).click();
      await page.getByRole('button', { name: /^При получении/ }).click();
      await page.getByRole('button', { name: 'Следующий месяц', exact: true }).click();
      await page.getByRole('button', { name: '1', exact: true }).click();
      await page.locator('button:not([disabled])').filter({ hasText: /\d{2}:\d{2}\s*[–-]\s*\d{2}:\d{2}/ }).first().click();
      await page.getByRole('button', { name: 'Создать заказ', exact: true }).click();
      if (disconnected) {
        const check = page.getByRole('button', { name: 'Проверить заказ', exact: true });
        await expect(check).toBeVisible();
        await page.reload();
        await check.click();
        await expect(page).toHaveURL(url => url.pathname === '/profile/orders/' + orders[0]);
      } else {
        await expect(page).toHaveURL(url => url.pathname === '/checkout/success' && url.searchParams.get('order_id') === String(orders[0]));
      }
      expect(orders).toHaveLength(1);
      expect(orders[0]).toBeGreaterThan(0);
      expect(keys).toHaveLength(disconnected ? 3 : 2);
      expect(keys[0]).toBeTruthy();
      expect(new Set(keys).size).toBe(1);
    } finally {
      for (const id of new Set(orders)) {
        await page.request.post(`/api/admin/orders/${id}/cancel`, { headers: admin, data: { reason: 'Order recovery cleanup' } });
      }
      await page.request.delete(cart, { headers });
      await page.request.delete(`/api/admin/products/${product.id}`, { headers: admin });
      await page.request.post('/api/auth/logout', { headers: admin, data: { refresh_token: auth.refresh_token } });
    }
  });
}
