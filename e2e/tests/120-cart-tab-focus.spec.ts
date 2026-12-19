import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const path of ['/cart', '/checkout']) {
  test(path + ' refreshes the items and both counters when returning from another tab', async ({ customer, consoleErrors }, testInfo) => {
    const { page, headers } = customer;
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const current = await page.request.get('/api/cart', { headers });
    expect(current.status()).toBe(200);
    const initial = await current.json();
    const other = await page.context().newPage();
    const errors: string[] = [];
    other.on('pageerror', error => errors.push(error.message));
    let id: number | undefined;
    try {
      await other.goto('/catalog?sort=name_asc');
      await other.waitForLoadState('networkidle');
      const card = other.locator('main article:visible').filter({ has: other.getByRole('button', { name: /^Добавить .* в корзину$/ }) }).first();
      const href = await card.locator('a[href^="/product/"]').first().getAttribute('href');
      expect(href).toBeTruthy();
      const adding = other.waitForResponse(r => r.url().endsWith('/api/cart/items') && r.request().method() === 'POST');
      await card.getByRole('button', { name: /^Добавить .* в корзину$/ }).click();
      const response = await adding;
      expect(response.status()).toBe(201);
      const cart = (await response.json()).cart;
      const productId = response.request().postDataJSON().product_id;
      id = cart.items.find((item: { product_id: number }) => item.product_id === productId).id;
      expect(cart.items_count).toBe(initial.items_count + 1);
      const header = page.locator('header a[href="/cart"]').first();
      const nav = page.locator('nav[aria-label="Мобильная навигация"] a[href="/cart"]');
      const product = cart.items.find((item: { id: number }) => item.id === id);
      const link = path === '/cart'
        ? page.locator('main a[href="' + href + '"]').first()
        : page.locator('#checkout-step-6').getByText(product.name, { exact: true });
      const returned = async () => {
        await page.bringToFront();
        // Headless browser contexts can leave both tabs focused.
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      };
      await returned();
      await expect(header).toHaveAttribute('aria-label', new RegExp('позиций — ' + cart.items_count + '$'));
      await expect(link).toBeVisible();
      await expect(nav).toContainText(String(cart.items_count));
      await page.screenshot({ path: testInfo.outputPath('updated-cart.png'), fullPage: true });
      await other.bringToFront();
      const removed = await other.request.delete('/api/cart/items/' + id, { headers });
      expect(removed.status()).toBe(200);
      id = undefined;
      await returned();
      await expect(link).toHaveCount(0);
      if (!initial.items_count) {
        await expect(header).toHaveAttribute('aria-label', 'Корзина');
        await expect(nav).not.toContainText(/\d/);
      } else {
        await expect(nav).toContainText(String(initial.items_count));
      }
      expect(errors).toEqual([]);
      expect(consoleErrors.errors).toEqual([]);
    } finally {
      if (id) expect((await page.request.delete('/api/cart/items/' + id, { headers })).status()).toBe(200);
      await other.close();
    }
  });
}
