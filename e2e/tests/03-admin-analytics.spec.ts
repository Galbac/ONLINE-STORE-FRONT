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
  const consent = page.getByRole('button', { name: 'Понятно', exact: true });
  await consent.click();
  await page.locator('input[name="login"]:visible').fill('+79990000001');
  await page.locator('input[name="password"]:visible').fill('StrongPassword123');
  await page.locator('button[type="submit"]:visible').click();
  await page.waitForURL((url) => url.pathname === '/admin/dashboard');
  const reports = page.getByRole('button', { name: 'Аналитика и отчёты', exact: true });
  if ((page.viewportSize()?.width ?? 1440) < 1024) await reports.click();
  const response = await analyticsResponse;
  expect(response.status()).toBe(200);
  return response.json();
}

test('admin financial card agrees with API and empty periods show zero bars', async ({ page, consoleErrors }) => {
  const data = await openAnalytics(page);
  const revenue = page.getByRole('link').filter({ has: page.getByText('Выручка', { exact: true }) });
  await expect(revenue).toBeVisible();
  const amount = (await revenue.locator('p').nth(1).innerText()).replace(/\s/g, '').replace(/[^\d,.-]/g, '').replace(',', '.');
  expect(Number(amount)).toBeCloseTo(Number(data.financial.net_revenue), 2);
  expect(Number(data.financial.net_revenue)).toBeCloseTo(Number(data.financial.total_revenue) - Number(data.financial.refunds_amount), 2);

  await page.getByRole('button', { name: 'Выбрать даты', exact: true }).click();
  await page.locator('#dashboard-date-from').fill('2099-01-01');
  await page.locator('#dashboard-date-to').fill('2099-01-01');
  const response = page.waitForResponse((r) => r.url().includes('/api/admin/dashboard/analytics?') && new URL(r.url()).searchParams.get('date_from') === '2099-01-01');
  await page.getByRole('button', { name: 'Применить', exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(revenue.locator('p').nth(1)).toHaveText(/0\s*₽/);
  const day = page.getByRole('button', { name: /1 янв\. 2099 г\. · 0\s*₽ · 0 заказов/ });
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await expect(day.locator('span[style*="height"]')).toHaveCSS('height', '0px');
  await expect(page.getByText('Нет доступных заказов', { exact: true })).toBeVisible();
  expect(consoleErrors.errors).toEqual([]);
});

test('failed analytics hides old metrics and retries the same period', async ({ page, consoleErrors }) => {
  await openAnalytics(page);
  const revenue = page.getByRole('link').filter({ has: page.getByText('Выручка', { exact: true }) });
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

test('revenue and funnel cards stay inside the dashboard with the selected bar visible', async ({ page, consoleErrors }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const data = await openAnalytics(page);
  const chart = page.getByRole('group', { name: 'Выручка по периодам' });
  const bars = chart.getByRole('button');
  await expect(bars).toHaveCount(data.sales_timeline.length);
  const visibleBar = () => chart.evaluate(group => {
    const active = group.querySelector('[aria-pressed=true]')?.getBoundingClientRect();
    const bounds = group.getBoundingClientRect();
    return !!active && active.left >= bounds.left - 1 && active.right <= bounds.right + 1;
  });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const title of ['Динамика выручки', 'Воронка заказов']) {
      const card = page.getByRole('heading', { name: title, exact: true }).locator('xpath=ancestor::section[1]');
      await expect(card).toBeVisible();
      const box = await card.boundingBox();
      expect(box!.x + box!.width, title).toBeLessThanOrEqual(width - 1);
    }
    await expect.poll(visibleBar).toBe(true);
    await bars.last().press('Home');
    await expect(bars.first()).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(visibleBar).toBe(true);
    await bars.first().press('End');
    await expect(bars.last()).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(visibleBar).toBe(true);
    await chart.screenshot({ path: testInfo.outputPath(`revenue-${width}.png`) });
  }
  expect(consoleErrors.errors).toEqual([]);
});

test('dashboard distinguishes zero rates from an empty period on the operations and products tabs', async ({ page, consoleErrors }) => {
  const data = await openAnalytics(page);
  const main = page.locator('main');
  const tab = (name: string) => main.getByRole('button', { name, exact: true });
  const value = (label: string) => main.getByText(label, { exact: true }).locator('..').locator('p').nth(1);
  const percent = (rate: number) => rate.toLocaleString('ru-RU') + '%';
  await tab('Клиенты и операции').click();
  expect(data.financial.paid_orders_count).toBeGreaterThan(0);
  expect(data.customers.period_buyers).toBeGreaterThan(0);
  await expect(value('Повторные покупатели')).toHaveText(percent(data.customers.repeat_purchase_rate));
  await expect(value('Доля отмен')).toHaveText(percent(data.operations!.cancel_rate_percent!));
  await page.getByRole('button', { name: 'Выбрать даты', exact: true }).click();
  await page.locator('#dashboard-date-from').fill('2099-01-02');
  await page.locator('#dashboard-date-to').fill('2099-01-02');
  await tab('Применить').click();
  await tab('Клиенты и операции').click();
  await expect(value('Повторные покупатели')).toHaveText('Нет данных');
  await expect(value('Доля отмен')).toHaveText('Нет данных');
  await tab('Продажи и товары').click();
  await expect(main.getByText('За выбранный период продаж нет.', { exact: true })).toBeVisible();
  await expect(main.getByText('Нет продаж по категориям за период', { exact: true })).toBeVisible();
  expect(consoleErrors.errors).toEqual([]);
});

test('repeat purchase rate uses eligible buyers even when all payments were refunded', async ({ page, consoleErrors }) => {
  const report = await openAnalytics(page);
  const main = page.locator('main');
  const click = (name: string) => main.getByRole('button', { name, exact: true }).click();
  const rate = main.getByText('Повторные покупатели', { exact: true }).locator('..').locator('p').nth(1);
  await page.route('**/api/admin/dashboard/analytics?*', route => {
    const returned = new URL(route.request().url()).searchParams.get('period') === 'yesterday';
    return route.fulfill({ json: {
      ...report,
      financial: { ...report.financial, orders_count: 1, paid_orders_count: 1, total_revenue: '100.00', refunds_amount: returned ? '100.00' : '0.00', net_revenue: returned ? '0.00' : '100.00' },
      customers: { ...report.customers, period_buyers: returned ? 0 : 1, repeat_customers: 0, repeat_purchase_rate: 0 },
    } });
  });
  await click('Клиенты и операции');
  for (const [label, expected] of [['Вчера', 'Нет данных'], ['Сегодня', '0%']] as const) {
    const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/admin/dashboard/analytics');
    await click(label);
    expect((await refreshed).status()).toBe(200);
    await expect(rate).toHaveText(expected);
  }
  expect(consoleErrors.errors).toEqual([]);
});

test('dashboard refreshes its overview once and recovers from an unavailable summary', async ({ page, consoleErrors }) => {
  await openAnalytics(page);
  let requests = 0;
  await page.route('**/api/admin/dashboard', route => {
    if (++requests === 1) return route.fulfill({ status: 503, json: { detail: 'Перерыв связи' } });
    return route.continue();
  });
  await page.evaluate(() => {
    document.dispatchEvent(new CustomEvent('grocery-live', { detail: new Set(['catalog', 'staff-orders']) }));
  });
  const warning = page.getByRole('status').filter({ hasText: 'Не удалось обновить сводку' });
  await expect(warning).toBeVisible();
  expect(requests).toBe(1);
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/admin/dashboard');
  await warning.getByRole('button', { name: 'Повторить' }).click();
  expect((await response).status()).toBe(200);
  await expect(warning).toHaveCount(0);
  expect(requests).toBe(2);
  expect(consoleErrors.errors).toEqual([]);
});
