import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('hourly chart renders real zero heights, proportional positive bars and keyboard scrolling', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(90_000);
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  const headers = { Authorization: `Bearer ${token}` };
  const current = await page.request.get('/api/admin/dashboard/analytics?period=week', { headers });
  expect(current.status()).toBe(200);
  const baseline = await current.json();
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
  await page.route('**/api/admin/dashboard/analytics?*', route => {
    const date = new URL(route.request().url()).searchParams.get('date_from');
    if (date !== '2000-03-01' && date !== '2000-03-02') return route.continue();
    return route.fulfill({ json: {
      ...baseline, date_from: date, date_to: date, period: 'custom',
      hourly_distribution: Array.from({ length: 24 }, (_, hour) => ({ hour, amount: '0.00', orders_count: date === '2000-03-01' ? hour === 10 ? 4 : hour === 11 ? 2 : 0 : 0 })),
    } });
  });
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/admin/dashboard');
    if (width < 1024) await page.getByRole('button', { name: 'Аналитика и отчёты', exact: true }).click();
    for (const date of ['2000-03-01', '2000-03-02']) {
      await page.locator('main:visible button[aria-expanded]:visible').filter({ has: page.locator('svg.lucide-calendar') }).click();
      await page.locator('#dashboard-date-from').fill(date);
      await page.locator('#dashboard-date-to').fill(date);
      const received = page.waitForResponse(response => new URL(response.url()).pathname === '/api/admin/dashboard/analytics' && new URL(response.url()).searchParams.get('date_from') === date);
      await page.getByRole('button', { name: 'Применить', exact: true }).click();
      expect((await received).status()).toBe(200);
      await page.getByRole('button', { name: 'Клиенты и операции', exact: true }).click();
      const chart = page.getByRole('group', { name: 'Заказы по часам', exact: true });
      const zeros = chart.locator('[title$=" — заказов: 0"]');
      await expect(zeros).toHaveCount(date === '2000-03-01' ? 22 : 24);
      await expect.poll(() => zeros.evaluateAll(elements => elements.every(element => element.getBoundingClientRect().height === 0))).toBe(true);
      if (date === '2000-03-01') {
        await expect(chart.getByRole('img', { name: '10:00 — заказов: 4', exact: true })).toHaveCount(1);
        await expect(chart.getByRole('img', { name: '11:00 — заказов: 2', exact: true })).toHaveCount(1);
        await expect.poll(() => chart.evaluate(element => {
          const high = element.querySelector('[title="10:00 — заказов: 4"]')!.getBoundingClientRect().height;
          const low = element.querySelector('[title="11:00 — заказов: 2"]')!.getBoundingClientRect().height;
          return high > 0 ? low / high : 0;
        })).toBeCloseTo(0.5, 2);
      }
      await chart.focus();
      await expect(chart).toBeFocused();
      if (await chart.evaluate(element => element.scrollWidth > element.clientWidth + 1)) {
        await page.keyboard.press('ArrowRight');
        await expect.poll(() => chart.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
        await page.keyboard.press('ArrowLeft');
        await expect.poll(() => chart.evaluate(element => element.scrollLeft)).toBe(0);
      }
      await page.screenshot({ path: testInfo.outputPath(`${width}-${date}.png`), fullPage: true, scale: 'css', animations: 'disabled' });
    }
    await page.waitForLoadState('networkidle');
  }
  expect(consoleErrors.errors).toEqual([]);
});
