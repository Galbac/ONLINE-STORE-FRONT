import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('favorites keep failed removals visible and retry only the remaining items', async ({ customer, consoleErrors }, testInfo) => {
  const { page } = customer;
  const products = await page.request.get('/api/products?limit=2&in_stock=true');
  expect(products.status()).toBe(200);
  type Product = { id: number, name: string };
  const initial: [Product, Product] = (await products.json()).items;
  expect(initial).toHaveLength(2);
  let items = initial.slice();
  let fail = true;
  const calls: number[] = [];
  await page.route(url => url.pathname === '/api/favorites', route => route.fulfill({
    json: { items, total: items.length, page: 1, limit: 100, pages: 1 },
  }));
  await page.route(url => /^\/api\/favorites\/\d+$/.test(url.pathname), route => {
    expect(route.request().method()).toBe('DELETE');
    const id = Number(new URL(route.request().url()).pathname.split('/').pop());
    calls.push(id);
    if (fail && id === initial[1].id) return route.fulfill({ status: 503, json: { detail: 'Не удалось удалить товар' } });
    items = items.filter(item => item.id !== id);
    return route.fulfill({ json: { message: 'Удалено', product_id: id } });
  });

  await page.goto('/profile/favorites');
  const main = page.locator('main');
  const list = main.getByRole('region', { name: 'Список избранных товаров' });
  const button = main.getByRole('button', { name: 'Очистить все товары из избранного', exact: true });
  const header = page.locator('header a[href="/profile/favorites"]').first();
  await expect(list.getByRole('button', { name: /^Убрать .* из избранного$/ })).toHaveCount(2);
  await expect(header).toContainText('2');
  await button.click();
  await expect(main.getByRole('alert')).toContainText(/Не удалось удалить/);
  await expect(list).toContainText(initial[1].name);
  await expect(list).not.toContainText(initial[0].name);
  await expect(header).toContainText('1');
  expect(calls.slice().sort()).toEqual(initial.map(item => item.id).sort());
  await page.screenshot({ path: testInfo.outputPath('favorites-partial.png'), fullPage: true });

  await page.reload();
  await expect(header).toContainText('1');
  await list.getByRole('button', { name: 'Убрать ' + initial[1].name + ' из избранного', exact: true }).click();
  await expect(main.getByRole('alert')).toContainText('Не удалось удалить товар');
  await expect(header).toContainText('1');
  await expect(list).toContainText(initial[1].name);
  fail = false;
  await button.click();
  await expect(main.getByText('В избранном пока пусто', { exact: true })).toBeVisible();
  await expect(main.getByRole('alert')).toHaveCount(0);
  await expect(header).toHaveText('Избранное');
  await expect.poll(() => calls.slice(2)).toEqual([initial[1].id, initial[1].id]);
  await page.reload();
  await expect(main.getByText('В избранном пока пусто', { exact: true })).toBeVisible();
  expect(items).toEqual([]);
  expect(consoleErrors.errors).toEqual([]);
});
