import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('admin pages do not start client cart, favorites or recommendations requests', async ({ page, context, baseURL, consoleErrors }) => {
  test.setTimeout(60000);
  const login = async (phone: string) => {
    const response = await page.request.post('/api/auth/login', { data: { login: phone, password: 'StrongPassword123' } });
    expect(response.status()).toBe(200);
    return (await response.json()).access_token as string;
  };
  const admin = await login('+79990000001'), customer = await login('+79990000003');
  const origin = new URL(baseURL!).origin;
  await context.addCookies([{ name: 'admin_access_token', value: admin, url: origin }, { name: 'access_token', value: customer, url: origin }]);
  await context.addInitScript(({ admin, customer }) => {
    sessionStorage.setItem('admin_access_token', admin);
    localStorage.setItem('access_token', customer);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, { admin, customer });
  const paths: string[] = [];
  const clientPaths = new Set(['/api/delivery/options', '/api/delivery/pickup-points', '/api/profile/orders', '/api/products', '/api/products/popular', '/api/cart', '/api/cart/summary', '/api/favorites']);
  page.on('request', request => { const path = new URL(request.url()).pathname; if (clientPaths.has(path)) paths.push(path); });
  for (const width of [390, 768, 1440]) {
    paths.length = 0;
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/admin/promo-codes/create');
    await expect(page.getByRole('heading', { name: 'Создание промокода', exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(paths).toEqual([]);
  }
  const products = page.waitForResponse(r => new URL(r.url()).pathname === '/api/products');
  await page.goto('/catalog');
  const catalog = await products;
  expect(catalog.status()).toBe(200);
  expect((await catalog.json()).items.length).toBeGreaterThan(0);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('main:visible')).toBeVisible();
  expect(paths).toContain('/api/cart');
  expect(paths).toContain('/api/favorites');
  expect(consoleErrors.errors).toEqual([]);
});
