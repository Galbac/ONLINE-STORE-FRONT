import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('processing tab counts and displays orders awaiting confirmation and keeps the selection after reload', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(60000);
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  const listResponse = await page.request.get('/api/profile/orders?limit=3', { headers: { Authorization: `Bearer ${token}` } });
  expect(listResponse.status()).toBe(200);
  const list = await listResponse.json();
  expect(list.items.length).toBeGreaterThanOrEqual(3);
  const statuses = ['awaiting_confirmation', 'confirmed', 'new'];
  const items = list.items.slice(0, 3).map((item: Record<string, unknown>, index: number) => ({ ...item, status: statuses[index], delivery_type: 'pickup' }));
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
  }, token);
  await page.route('**/api/profile/orders?*', route => {
    const group = new URL(route.request().url()).searchParams.get('status_group');
    const selected = group === 'processing' ? items.slice(0, 2) : group === 'new' ? items.slice(2) : items;
    return route.fulfill({ json: { ...list, total: selected.length, items: selected, status_counts: { awaiting_confirmation: 1, confirmed: 1, new: 1 } } });
  });
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/profile/orders');
    const processing = page.getByRole('button', { name: /^В обработке\s+2$/ });
    await expect(processing).toBeVisible();
    await processing.click();
    await expect(page).toHaveURL(/status=processing/);
    await expect(processing).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('main article')).toHaveCount(2);
    await expect(page.locator('main article').getByRole('status', { name: 'Статус заказа' }).filter({ hasText: 'Ожидает подтверждения' })).toHaveCount(1);
    await page.reload();
    await expect(processing).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('main article')).toHaveCount(2);
    await page.screenshot({ path: testInfo.outputPath(`processing-awaiting-${width}.png`), fullPage: true });
    await page.getByRole('button', { name: /^Новые\s+1$/ }).click();
    await expect(page.locator('main article')).toHaveCount(1);
    await page.getByRole('button', { name: /^Все заказы\s+3$/ }).click();
    await expect(page.locator('main article')).toHaveCount(3);
    await page.waitForLoadState('networkidle');
  }
  expect(consoleErrors.errors).toEqual([]);
});
