import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('authenticated home includes the latest-order banner in the initial server render', async ({ page, context, baseURL }) => {
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token;
  const orders = await page.request.get('/api/orders/my?limit=1&page=1', { headers: { Authorization: `Bearer ${token}` } });
  expect(orders.status()).toBe(200);
  const latest = (await orders.json()).items[0];
  expect(latest).toBeTruthy();
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
  const response = await page.goto('/');
  const html = await response!.text();
  expect(html).toMatch(/<h3[^>]*>Повторить прошлый заказ<\/h3>/);
  await expect(page.getByRole('heading', { name: 'Повторить прошлый заказ', exact: true })).toBeVisible();
  await expect(page.locator('main:visible').getByText(`Заказ ${latest.order_number}`, { exact: false })).toBeVisible();
});

test('guest server render does not reveal customer order information', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('main:visible')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Повторить прошлый заказ', exact: true })).toHaveCount(0);
});
