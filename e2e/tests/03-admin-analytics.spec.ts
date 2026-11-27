import { test, expect } from '../helpers/test-base';
import type { Page } from '@playwright/test';
import type { AdminAnalyticsResponse } from '../../src/entities/admin-dashboard';

// API fault injection must reach Playwright routing instead of a service worker.
test.use({ serviceWorkers: 'block' });

async function openAnalytics(page: Page): Promise<AdminAnalyticsResponse> {
  const analyticsResponse = page.waitForResponse((response) =>
    response.request().method() === 'GET' && response.url().includes('/api/admin/dashboard/analytics?'),
  );
  await page.goto('/admin/login');
  await page.locator('input[name="login"]:visible').fill('+79990000001');
  await page.locator('input[name="password"]:visible').fill('StrongPassword123');
  await page.locator('button[type="submit"]:visible').click();
  await page.waitForURL((url) => url.pathname === '/admin/dashboard');
  const response = await analyticsResponse;
  expect(response.status()).toBe(200);
  return response.json();
}

test('admin financial card agrees with API and empty periods show zero bars', async ({ page, consoleErrors }) => {
  const data = await openAnalytics(page);
  const revenue = page.locator('article').filter({ has: page.getByText('Выручка', { exact: true }) });
  await expect(revenue).toBeVisible();
  const amount = (await revenue.locator('p').nth(1).innerText()).replace(/\s/g, '').replace(/[^\d,.-]/g, '').replace(',', '.');
  expect(Number(amount)).toBeCloseTo(Number(data.financial.net_revenue), 2);
  expect(Number(data.financial.net_revenue)).toBeCloseTo(Number(data.financial.total_revenue) - Number(data.financial.refunds_amount), 2);

  await page.locator('button').filter({ has: page.locator('svg.lucide-calendar') }).click();
  await page.locator('#dashboard-date-from').fill('2099-01-01');
  await page.locator('#dashboard-date-to').fill('2099-01-01');
  const response = page.waitForResponse((r) => r.url().includes('/api/admin/dashboard/analytics?') && new URL(r.url()).searchParams.get('date_from') === '2099-01-01');
  await page.getByRole('button', { name: 'Применить', exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(revenue.locator('p').nth(1)).toHaveText(/0\s*₽/);
  await expect(page.locator('[title^="2099-01-01:"]')).toHaveCSS('height', '0px');
  await expect(page.getByText('Нет доступных заказов', { exact: true })).toBeVisible();
  expect(consoleErrors.errors).toEqual([]);
});

test('failed analytics hides old metrics and retries the same period', async ({ page, consoleErrors }) => {
  await openAnalytics(page);
  const revenue = page.locator('article').filter({ has: page.getByText('Выручка', { exact: true }) });
  await expect(revenue).toBeVisible();
  const route = '**/api/admin/dashboard/analytics?*';
  await page.route(route, (request) => request.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Аналитика временно недоступна' }) }));
  await page.getByRole('button', { name: 'Сегодня', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Аналитика временно недоступна' })).toBeVisible();
  await expect(revenue).toHaveCount(0);
  await page.unroute(route);
  const response = page.waitForResponse((r) => r.url().includes('/api/admin/dashboard/analytics?'));
  await page.getByRole('button', { name: 'Повторить загрузку', exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(revenue).toBeVisible();
  await expect(page.locator('main [role="alert"]')).toHaveCount(0);
  expect(consoleErrors.errors).toEqual([]);
});

test('long order numbers never overlap the status or price in the dashboard', async ({ page }, testInfo) => {
  const number = 'LONG-ORDER-' + '1234567890'.repeat(8);
  await page.route('**/api/admin/orders?*', async route => {
    const response = await route.fetch();
    const body = await response.json();
    expect(body.items.length).toBeGreaterThan(0);
    body.items[0].order_number = number;
    await route.fulfill({ response, json: body });
  });
  await openAnalytics(page);
  const row = page.locator('main a').filter({ hasText: number });
  await expect(row).toBeVisible();
  const details = await row.locator(':scope > div').boundingBox();
  const price = await row.locator(':scope > span').boundingBox();
  expect(details).not.toBeNull();
  expect(price).not.toBeNull();
  expect(details!.x + details!.width).toBeLessThanOrEqual(price!.x - 8);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.screenshot({ path: testInfo.outputPath('long-order-number.png'), fullPage: true });
});
