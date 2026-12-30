import { randomInt, randomUUID } from 'node:crypto';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('inventory summary follows product activation after warmed reads and page reloads', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(90_000);
  const login = await page.request.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const headers = { Authorization: `Bearer ${(await login.json()).access_token}` };
  const suffix = randomUUID();
  const phone = '+7997' + randomInt(10_000_000).toString().padStart(7, '0');
  const password = 'InventoryAudit' + suffix + 'aA1';
  let actorId: number | undefined, productId: number | undefined;
  try {
    const actor = await page.request.post('/api/admin/staff', { headers, data: { name: 'Inventory publication audit ' + suffix, phone, password, role: 'content_manager' } });
    expect(actor.status()).toBe(201);
    actorId = (await actor.json()).id as number;
    const actorLogin = await page.request.post('/api/admin/auth/login', { data: { login: phone, password } });
    expect(actorLogin.status()).toBe(200);
    const token = (await actorLogin.json()).access_token as string;
    const actorHeaders = { Authorization: `Bearer ${token}` };
    const before = await page.request.get('/api/admin/dashboard', { headers: actorHeaders });
    expect(before.status()).toBe(200);
    const baseline = (await before.json()).products as { total_active: number; low_stock_count: number };
    const categories = await page.request.get('/api/categories');
    expect(categories.status()).toBe(200);
    const category = (await categories.json()).items[0] as { id: number };
    const product = await page.request.post('/api/admin/products', { headers, data: {
      name: 'Inventory publication audit ' + suffix, slug: 'inventory-publication-' + suffix, category_id: category.id,
      price: '100', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 1, low_stock_threshold: 5,
    } });
    expect(product.status()).toBe(201);
    productId = (await product.json()).id as number;
    await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
    await context.addInitScript(token => {
      sessionStorage.setItem('admin_access_token', token);
      localStorage.setItem('pobeda_cookie_consent', 'accepted');
    }, token);
    const checkpoints = [];
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const active of [true, false]) {
        expect((await page.request.patch(`/api/admin/products/${productId}`, { headers, data: { is_active: active } })).status()).toBe(200);
        const response = await page.request.get('/api/admin/dashboard', { headers: actorHeaders });
        expect(response.status()).toBe(200);
        const summary = await response.json();
        expect(summary.sales).toBeNull();
        expect(summary.products.total_active).toBe(baseline.total_active + Number(active));
        expect(summary.products.low_stock_count).toBe(baseline.low_stock_count + Number(active));
        await page.goto('/admin/dashboard');
        await page.waitForLoadState('networkidle');
        for (const [label, count] of [['Активных товаров', summary.products.total_active], ['К пополнению', summary.products.low_stock_count]] as const) {
          const card = page.getByRole('main').getByRole('link').filter({ hasText: label });
          await expect(card).toBeVisible();
          const filters = new URL((await card.getAttribute('href'))!, page.url()).searchParams;
          expect(filters.get('is_active')).toBe('true');
          expect(filters.get('low_stock')).toBe(label === 'К пополнению' ? 'true' : null);
          const value = card.locator('b');
          await expect.poll(async () => (await value.innerText()).replace(/\s/g, '')).toBe(String(count));
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await page.screenshot({ path: testInfo.outputPath(`inventory-${width}-${active ? 'active' : 'inactive'}.png`), fullPage: true });
        checkpoints.push({ width, active, total_active: summary.products.total_active, low_stock_count: summary.products.low_stock_count });
      }
    }
    await testInfo.attach('inventory-checkpoints', { body: JSON.stringify(checkpoints), contentType: 'application/json' });
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    if (productId !== undefined) expect((await page.request.delete(`/api/admin/products/${productId}`, { headers })).status()).toBe(200);
    if (actorId !== undefined) expect((await page.request.delete(`/api/admin/staff/${actorId}`, { headers })).status()).toBe(200);
  }
});
