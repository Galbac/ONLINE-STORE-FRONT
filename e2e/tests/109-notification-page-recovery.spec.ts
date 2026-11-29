import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const phase of ['direct', 'read-last', 'empty'] as const) {
  for (const width of [390, 768, 1440]) {
    test(`notification ${phase} page recovery at ${width}px preserves the filter and available messages`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
      const login = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
      expect(login.status()).toBe(200);
      const token = (await login.json()).access_token as string;
      await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
      await context.addInitScript(token => {
        localStorage.setItem('access_token', token);
        localStorage.setItem('pobeda_cookie_consent', 'accepted');
        localStorage.setItem('pwa_dismissed', String(Date.now()));
      }, token);
      const notices = phase === 'empty' ? [] : Array.from({ length: 21 }, (_, index) => ({ id: 109000 + index, type: 'order_status', title: `Page recovery ${index + 1}`, message: 'An available notification', is_read: phase !== 'read-last', read_at: phase === 'read-last' ? null as string | null : '2026-11-28T12:00:00Z', created_at: '2026-11-28T12:00:00Z' }));
      await context.route('**/api/notifications/read-all', route => route.fulfill({ json: { updated_count: 0 } }));
      await context.route('**/api/notifications/unread-count', route => route.fulfill({ json: { unread_count: notices.filter(item => !item.is_read).length } }));
      await context.route('**/api/notifications/*/read', route => {
        const id = Number(new URL(route.request().url()).pathname.split('/').at(-2));
        const item = notices.find(item => item.id === id)!;
        item.is_read = true;
        item.read_at = '2026-11-28T13:00:00Z';
        return route.fulfill({ json: item });
      });
      await context.route('**/api/notifications?*', route => {
        const params = new URL(route.request().url()).searchParams;
        const currentPage = Number(params.get('page') || 1);
        const filtered = notices.filter(item => params.get('unread_only') !== 'true' || !item.is_read);
        return route.fulfill({ json: { items: filtered.slice((currentPage - 1) * 20, currentPage * 20), total: filtered.length, unread_count: notices.filter(item => !item.is_read).length, page: currentPage, limit: 20, pages: Math.ceil(filtered.length / 20) } });
      });
      await page.setViewportSize({ width, height: 1000 });
      const filter = phase === 'read-last' ? 'unread' : 'order';
      await page.goto(`/profile/notifications?filter=${filter}&page=${phase === 'read-last' ? 2 : 999}&source=audit`);
      if (phase === 'direct') {
        await page.waitForURL(url => url.searchParams.get('page') === '2');
        await expect(page.locator('main li h3')).toHaveText(['Page recovery 21']);
        await page.waitForLoadState('networkidle');
        await page.reload();
        await expect(page.locator('main li h3')).toHaveText(['Page recovery 21']);
      } else if (phase === 'read-last') {
        await expect(page.locator('main li h3')).toHaveText(['Page recovery 21']);
        await page.getByRole('button', { name: 'Отметить как прочитанное', exact: true }).click();
        await page.waitForURL(url => !url.searchParams.has('page'));
        await expect(page.locator('main li h3')).toHaveCount(20);
        await expect(page.getByText('Все уведомления прочитаны', { exact: true })).toHaveCount(0);
        expect(notices.filter(item => !item.is_read)).toHaveLength(20);
      } else {
        await page.waitForURL(url => !url.searchParams.has('page'));
        await expect(page.getByText('Уведомлений пока нет', { exact: true })).toBeVisible();
        await expect(page.locator('main li h3')).toHaveCount(0);
      }
      const current = new URL(page.url());
      expect(current.searchParams.get('filter')).toBe(filter);
      expect(current.searchParams.get('source')).toBe('audit');
      await page.waitForLoadState('networkidle');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`${phase}-${width}.png`), fullPage: true });
      expect(consoleErrors.errors).toEqual([]);
    });
  }
}
