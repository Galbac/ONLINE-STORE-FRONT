import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('a late initial cart read cannot roll back a product added from its page', async ({ customer, consoleErrors }, testInfo) => {
  const { page, headers, storeId } = customer;
  const previous = await page.request.get('/api/cart', { headers });
  expect(previous.status()).toBe(200);
  const before = await previous.json();
  const products = await page.request.get('/api/products?in_stock=true&limit=24&store_id=' + storeId);
  expect(products.status()).toBe(200);
  const product = (await products.json()).items.find((item: { id: number, is_available: boolean }) =>
    item.is_available && !before.items.some((old: { product_id: number }) => old.product_id === item.id));
  expect(product).toBeTruthy();

  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  let intercepted = false;
  await page.route(url => url.pathname === '/api/cart', async route => {
    const response = await route.fetch();
    intercepted = true;
    await delayed;
    await route.fulfill({ response });
  }, { times: 1 });
  let addedId: number | undefined;
  try {
    await page.goto('/product/' + product.slug);
    await expect.poll(() => intercepted).toBe(true);
    const post = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/cart/items');
    await page.getByRole('button', { name: /^В корзину •/ }).click();
    const response = await post;
    expect(response.status()).toBe(201);
    const cart = (await response.json()).cart;
    addedId = cart.items.find((item: { product_id: number }) => item.product_id === product.id).id;
    expect(cart.items_count).toBe(before.items_count + 1);
    const price = await page.evaluate(value => new Intl.NumberFormat('ru-RU', {
      minimumFractionDigits: 0, maximumFractionDigits: 2, style: 'currency', currency: 'RUB',
    }).format(Number(value)), cart.final_price);
    const verify = async () => {
      await expect(page.locator('header a[href="/cart"]').first()).toHaveAttribute('aria-label', 'Корзина на ' + price + ', позиций — ' + cart.items_count);
      await expect(page.locator('nav[aria-label="Мобильная навигация"] a[href="/cart"]')).toContainText(String(cart.items_count));
    };
    await verify();
    release();
    await page.waitForLoadState('networkidle');
    await verify();
    const persisted = await page.request.get('/api/cart', { headers });
    expect(persisted.status()).toBe(200);
    expect(await persisted.json()).toMatchObject({ final_price: cart.final_price, items_count: cart.items_count });
    await page.screenshot({ path: testInfo.outputPath('cart-after-late-read.png'), fullPage: true });
    await page.reload();
    await verify();
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    release();
    if (addedId) expect((await page.request.delete('/api/cart/items/' + addedId, { headers })).status()).toBe(200);
  }
});
