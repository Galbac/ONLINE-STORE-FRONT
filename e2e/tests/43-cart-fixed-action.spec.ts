import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('cart checkout action follows the mobile navigation breakpoint and leaves totals and footer reachable', async ({ page, context, baseURL }) => {
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token;
  const store = (await (await page.request.get('/api/delivery/pickup-points')).json()).items[0];
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }, { name: 'current_store_id', value: String(store.id), url: new URL(baseURL!).origin }]);
  await context.addInitScript(({ token, store }) => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, { token, store });
  const summary = { items_count: 1, total_quantity: '1', subtotal: '1500', discount_amount: '0', promo_discount_amount: '0', final_price: '1500', delivery_price: null, has_warnings: false, warnings_count: 0, promo_code: null };
  const cart = { ...summary, id: 97001, items: [{ id: 97001, product_id: 97001, name: 'Контроль видимости итоговой суммы', quantity: '1', unit: 'шт', price: '1500', total_price: '1500', final_price: '1500', is_available: true, stock_quantity: '10' }], warnings: [] };
  await context.route('**/api/cart**', route => {
    const path = new URL(route.request().url()).pathname;
    return path === '/api/cart' ? route.fulfill({ json: cart }) : path === '/api/cart/summary' ? route.fulfill({ json: summary }) : route.continue();
  });
  for (const width of [320, 390, 768, 1024, 1180, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/cart');
    const bill = page.getByRole('region', { name: 'Сводка заказа', exact: true });
    await expect(bill).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => {
      const scrolling = document.scrollingElement!;
      return Math.abs(scrolling.scrollHeight - scrolling.clientHeight - scrolling.scrollTop);
    })).toBeLessThanOrEqual(1);
    const bar = page.locator('main div.fixed');
    if (width >= 1280) {
      await expect(bar).toBeHidden();
      await expect(bill.getByRole('link', { name: 'Перейти к оформлению', exact: true })).toBeVisible();
      continue;
    }
    await expect(bar).toBeVisible();
    const bounds = (await bar.boundingBox())!;
    if (width < 1024) {
      const nav = (await page.locator('nav.fixed').boundingBox())!;
      expect(Math.abs(bounds.y + bounds.height - nav.y)).toBeLessThanOrEqual(1);
      const total = bill.getByText('Итого за товары', { exact: true }).locator('..');
      const row = (await total.boundingBox())!;
      expect(row.y + row.height).toBeLessThanOrEqual(bounds.y);
      expect(await total.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      })).toBe(true);
    } else {
      const safeBottom = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sab')) || 0);
      expect(Math.abs(bounds.y + bounds.height - (900 - safeBottom))).toBeLessThanOrEqual(1);
      const footer = (await page.getByRole('contentinfo').boundingBox())!;
      expect(footer.y + footer.height).toBeLessThanOrEqual(bounds.y);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
});
