import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('product actions use the current API price and stock after the catalog was loaded', async ({ page, context, baseURL, isMobile }) => {
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const headers = { Authorization: `Bearer ${(await auth.json()).access_token}` };
  const userAuth = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  const token = (await userAuth.json()).access_token as string;
  const categories = await (await page.request.get('/api/categories')).json();
  const store = (await (await page.request.get('/api/delivery/pickup-points')).json()).items[0];
  const suffix = Date.now();
  const created = await page.request.post('/api/admin/products', { headers, data: {
    name: `Quick view refresh regression ${suffix}`, slug: `quick-view-refresh-${suffix}`, category_id: categories.items[0].id,
    price: '2500', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 5, low_stock_threshold: 0,
  } });
  expect(created.status()).toBe(201);
  const product = await created.json();
  try {
    expect((await page.request.patch(`/api/admin/products/${product.id}/stores/${store.id}`, { headers, data: { stock_quantity: 5, price: '2500' } })).status()).toBe(200);
    const origin = new URL(baseURL ?? 'http://localhost:3000').origin;
    await context.addCookies([{ name: 'access_token', value: token, url: origin }, { name: 'current_store_id', value: String(store.id), url: origin }]);
    await context.addInitScript(({ token, store }) => {
      localStorage.setItem('access_token', token);
      localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
      localStorage.setItem('pobeda_cookie_consent', 'accepted');
      localStorage.setItem('pwa_dismissed', String(Date.now()));
    }, { token, store });
    await page.goto(`/search?q=${encodeURIComponent(product.name)}`);
    const card = page.locator('article').filter({ has: page.getByRole('link', { name: product.name, exact: true }) }).first();
    await expect(card).toBeVisible();
    expect((await page.request.patch(`/api/admin/products/${product.id}/stores/${store.id}`, { headers, data: { stock_quantity: 0, price: '2750' } })).status()).toBe(200);
    if (isMobile) {
      await page.goto(`/product/${product.slug}`);
      await expect(page.getByRole('heading', { name: product.name, exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Уведомить', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: /^В корзину •/ })).toHaveCount(0);
    } else {
      let failDetail = true;
      await page.route('**/api/products/**', route => new URL(route.request().url()).pathname.endsWith(product.slug) && failDetail
        ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Актуальные данные временно недоступны' }) })
        : route.continue());
      const trigger = card.getByRole('button', { name: 'Быстрый просмотр', exact: true });
      const detailResponse = page.waitForResponse(response => response.url().includes('/api/products/') && response.url().includes(product.slug));
      await trigger.focus();
      await page.keyboard.press('Enter');
      expect((await detailResponse).status()).toBe(503);
      const dialog = page.getByRole('dialog', { name: product.name, exact: true });
      await expect(dialog.getByRole('alert')).toContainText('Актуальные данные временно недоступны');
      await expect(dialog.getByRole('button', { name: /^В корзину/ })).toHaveCount(0);
      failDetail = false;
      const retried = page.waitForResponse(response => response.url().includes('/api/products/') && response.url().includes(product.slug) && response.status() === 200);
      await dialog.getByRole('button', { name: 'Повторить загрузку', exact: true }).click();
      const response = await retried;
      await expect.poll(() => dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
      const detail = await response.json();
      expect(Number(detail.price)).toBe(2750);
      expect(detail.is_available).toBe(false);
      await expect(dialog.getByText(/^2\s*750\s*₽$/)).toBeVisible();
      await expect(dialog.getByRole('button', { name: /^В корзину/ })).toHaveCount(0);
      const notify = dialog.getByRole('button', { name: 'Уведомить', exact: true });
      await notify.focus();
      await page.keyboard.press('Enter');
      const subscription = page.getByRole('dialog', { name: 'Уведомить о поступлении', exact: true });
      await expect(subscription).toBeVisible();
      await expect.poll(() => subscription.evaluate(el => el.contains(document.activeElement))).toBe(true);
      await page.keyboard.press('Escape');
      await expect(subscription).not.toBeVisible();
      await expect(dialog).toBeVisible();
      await expect(notify).toBeFocused();
      expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
      await expect(trigger).toBeFocused();
    }
  } finally {
    await page.request.delete(`/api/admin/products/${product.id}`, { headers });
  }
});
