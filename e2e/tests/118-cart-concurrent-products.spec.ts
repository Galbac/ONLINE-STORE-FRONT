import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('two catalog additions acknowledged out of order remain visible in both cards and totals', async ({ customer, consoleErrors }, testInfo) => {
  const { page, headers } = customer;
  await page.goto('/catalog?sort=name_asc');
  await page.waitForLoadState('networkidle');
  const cards = page.locator('main article:visible').filter({ has: page.getByRole('button', { name: /^Добавить .* в корзину$/ }) });
  expect(await cards.count()).toBeGreaterThanOrEqual(2);
  const links = await Promise.all([0, 1].map(n => cards.nth(n).locator('a[href^="/product/"]').first().getAttribute('href')));
  const targets = links.map(href => page.locator('main article:visible').filter({ has: page.locator('a[href="' + href + '"]') }));
  const initial = await page.request.get('/api/cart', { headers });
  expect(initial.status()).toBe(200);
  const before = await initial.json();
  const added = new Set<number>();
  let release!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  let first = true;
  await page.route(url => url.pathname === '/api/cart/items', async route => {
    expect(route.request().method()).toBe('POST');
    const productId = route.request().postDataJSON().product_id;
    const response = await route.fetch();
    expect(response.status()).toBe(201);
    const cart = (await response.json()).cart;
    const id = cart.items.find((item: { product_id: number }) => item.product_id === productId).id;
    expect(before.items.some((item: { id: number }) => item.id === id)).toBe(false);
    added.add(id);
    if (first) {
      first = false;
      await barrier;
    }
    await route.fulfill({ response });
  });

  try {
    for (const [index, target] of targets.entries()) {
      await target.getByRole('button', { name: /^Добавить .* в корзину$/ }).click();
      await expect.poll(() => added.size).toBe(index + 1);
    }
    const header = page.locator('header a[href="/cart"]').first();
    const expectedCount = before.items_count + 2;
    await expect(header).toHaveAttribute('aria-label', new RegExp('позиций — ' + expectedCount + '$'));
    release();
    await page.waitForLoadState('networkidle');
    const current = await page.request.get('/api/cart', { headers });
    expect(current.status()).toBe(200);
    const saved = await current.json();
    expect(saved.items_count).toBe(expectedCount);
    const price = await page.evaluate(value => new Intl.NumberFormat('ru-RU', {
      minimumFractionDigits: 0, maximumFractionDigits: 2, style: 'currency', currency: 'RUB',
    }).format(Number(value)), saved.final_price);
    const verify = async () => {
      await expect(header).toHaveAttribute('aria-label', 'Корзина на ' + price + ', позиций — ' + expectedCount);
      await expect(page.locator('nav[aria-label="Мобильная навигация"] a[href="/cart"]')).toContainText(String(expectedCount));
      for (const target of targets) await expect(target.getByRole('button', { name: /^Увеличить на/ })).toBeEnabled();
    };
    await verify();
    await page.screenshot({ path: testInfo.outputPath('two-products.png'), fullPage: true });
    await page.reload();
    await verify();
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    release();
    for (const id of added) expect((await page.request.delete('/api/cart/items/' + id, { headers })).status()).toBe(200);
  }
});
