import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('analytics preserves early calendar years and shows API validation errors without technical prefixes', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(90000);
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token: string = (await login.json()).access_token;
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/admin/dashboard');
    if (width < 1024) await page.getByRole('button', { name: 'Аналитика и отчёты', exact: true }).click();
    await page.waitForLoadState('networkidle');
    const calendar = page.locator('main:visible button[aria-expanded]:visible').filter({ has: page.locator('svg.lucide-calendar') });
    for (const [date, label, status] of [
      ['0001-01-01', '1 янв. 1 г. — 1 янв. 1 г.', 400],
      ['0001-01-02', '2 янв. 1 г. — 2 янв. 1 г.', 200],
      ['0099-12-31', '31 дек. 99 г. — 31 дек. 99 г.', 200],
      ['9999-12-31', '31 дек. 9999 г. — 31 дек. 9999 г.', 200],
    ] as const) {
      await calendar.click();
      await page.locator('#dashboard-date-from').fill(date);
      await page.locator('#dashboard-date-to').fill(date);
      const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/admin/dashboard/analytics' && new URL(r.url()).searchParams.get('date_from') === date);
      await page.getByRole('button', { name: 'Применить', exact: true }).click();
      const received = await response;
      expect(received.status()).toBe(status);
      await expect(calendar).toHaveText(label);
      const revenue = page.getByRole('link', { name: /^Выручка / });
      if (status === 400) {
        await expect(page.locator('main [role=alert] p')).toHaveText('Неверные даты');
        await expect(revenue).toHaveCount(0);
        const repeated = page.waitForResponse(r => new URL(r.url()).pathname === '/api/admin/dashboard/analytics' && new URL(r.url()).searchParams.get('date_from') === date);
        await page.getByRole('button', { name: 'Повторить загрузку', exact: true }).click();
        expect((await repeated).status()).toBe(400);
        await expect(page.locator('main [role=alert] p')).toHaveText('Неверные даты');
      } else {
        const data = await received.json();
        expect(data.date_from).toBe(date);
        expect(data.date_to).toBe(date);
        expect(Number(data.financial.net_revenue)).toBe(0);
        await expect(revenue).toHaveAccessibleName(/^Выручка 0\s*₽/);
        await expect(page.locator('main [role=alert]')).toHaveCount(0);
      }
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: testInfo.outputPath(`${date}-${width}.png`), fullPage: true });
    }
  }
  expect(consoleErrors.errors).toEqual([]);
});
