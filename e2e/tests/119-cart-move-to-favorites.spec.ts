import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('saving a cart item to favorites and then removing it reports each failure without duplicates', async ({ customer, consoleErrors }, testInfo) => {
  const { page, headers, storeId } = customer;
  const get = async (path: string) => {
    const response = await page.request.get('/api/' + path, { headers });
    expect(response.status()).toBe(200);
    return response.json();
  };
  const favorites = () => get('favorites?limit=100');
  const current = () => get('cart');
  const existing = (await favorites()).items.map((item: { id: number }) => item.id);
  const old = (await current()).items.map((item: { product_id: number }) => item.product_id);
  const products = await get('products?limit=24&in_stock=true&store_id=' + storeId);
  const product = products.items.find((item: { id: number, is_available: boolean }) =>
    item.is_available && !existing.includes(item.id) && !old.includes(item.id));
  expect(product).toBeTruthy();
  const added = await page.request.post('/api/cart/items', { headers, data: {
    product_id: product.id, quantity: Number(product.min_quantity ?? product.quantity_step ?? 1),
  } });
  expect(added.status()).toBe(201);
  const item = (await added.json()).cart.items.find((item: { product_id: number }) => item.product_id === product.id);
  const favoritePath = '/api/favorites/' + product.id;
  const itemPath = '/api/cart/items/' + item.id;
  const favoriteCount = async () => (await favorites()).items.filter((value: { id: number }) => value.id === product.id).length;

  try {
    let removed = 0;
    page.on('request', request => {
      if (request.method() === 'DELETE' && new URL(request.url()).pathname === itemPath) removed++;
    });
    await page.route(url => url.pathname === favoritePath, route => route.fulfill({ status: 503,
      json: { detail: 'Избранное временно недоступно' },
    }), { times: 1 });
    await page.route(url => url.pathname === itemPath, route => route.fulfill({ status: 503,
      json: { detail: 'Не удалось убрать позицию из корзины' },
    }), { times: 1 });
    await page.goto('/cart');
    const main = page.getByRole('main');
    const move = main.getByRole('button', { name: 'Добавить ' + item.name + ' в избранное', exact: true });
    const saved = main.getByRole('button', { name: 'Убрать ' + item.name + ' из избранного', exact: true });
    const remove = main.getByRole('button', { name: 'Удалить ' + item.name + ' из корзины', exact: true });
    const error = main.getByRole('alert');
    await move.click();
    await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Избранное временно недоступно' })).toBeVisible();
    await expect(move).toBeEnabled();
    expect(removed).toBe(0);
    expect(await favoriteCount()).toBe(0);
    await move.click();
    await expect(saved).toBeEnabled();
    await expect(saved).toHaveAttribute('aria-pressed', 'true');
    expect(removed).toBe(0);
    expect(await favoriteCount()).toBe(1);
    await remove.click();
    await expect(error).toContainText('Не удалось убрать позицию из корзины');
    await expect(remove).toBeEnabled();
    await expect(saved).toBeEnabled();
    expect(removed).toBe(1);
    expect(await favoriteCount()).toBe(1);
    await page.screenshot({ path: testInfo.outputPath('favorite-saved-cart-unchanged.png'), fullPage: true });

    await remove.click();
    await expect(remove).toHaveCount(0);
    await expect(error).toHaveCount(0);
    expect(removed).toBe(2);
    expect(await favoriteCount()).toBe(1);
    expect((await current()).items.map((row: { product_id: number }) => row.product_id)).toEqual(old);
    await page.reload();
    await expect(main.getByRole('heading', { name: 'Корзина', exact: true })).toBeVisible();
    await expect(remove).toHaveCount(0);
    await page.goto('/profile/favorites');
    await expect(main.getByRole('button', { name: 'Убрать ' + item.name + ' из избранного', exact: true })).toBeVisible();
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    if ((await current()).items.some((row: { id: number }) => row.id === item.id)) {
      expect((await page.request.delete(itemPath, { headers })).status()).toBe(200);
    }
    if (await favoriteCount()) expect((await page.request.delete(favoritePath, { headers })).status()).toBe(200);
  }
});
