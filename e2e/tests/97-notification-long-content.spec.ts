import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('long notification titles and messages remain readable inside narrow cards', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, token);
  const notices = [false, true].map((is_read, index) => ({
    id: 970000 + index, type: 'order_status', title: 'Заказ ' + 'ДлинныйНомерЗаказа'.repeat(12) + ' подтверждён',
    message: 'Информация ' + 'БезПробелов'.repeat(80) + ' — данные заказа полностью сохранены.',
    is_read, read_at: is_read ? '2026-11-29T04:00:00+03:00' : null, created_at: '2026-11-29T03:00:00+03:00',
  }));
  await context.route('**/api/notifications/read-all', route => route.fulfill({ json: { updated_count: 0 } }));
  await context.route('**/api/notifications?*', route => route.fulfill({ json: { items: notices, total: 2, unread_count: 1, page: 1, limit: 20, pages: 1 } }));
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/profile/notifications');
    const items = page.locator('main li').filter({ has: page.locator('h3').filter({ hasText: notices[0].title }) });
    await expect(items).toHaveCount(2);
    for (const item of await items.all()) {
      await expect(item.locator('h3')).toHaveText(notices[0].title);
      await expect(item.locator('p').first()).toHaveText(notices[0].message);
      const metrics = await item.evaluate(item => {
        const card = item.getBoundingClientRect();
        return [...item.querySelectorAll('h3,p')].map(element => {
          const box = element.getBoundingClientRect();
          const range = document.createRange(); range.selectNodeContents(element);
          return { left: box.left, right: box.right, cardLeft: card.left, cardRight: card.right,
            clippedWidth: element.scrollWidth > element.clientWidth + 1,
            clippedHeight: element.scrollHeight > element.clientHeight + 1,
            lines: range.getClientRects().length, ellipsis: getComputedStyle(element).textOverflow === 'ellipsis' };
        });
      });
      for (const metric of metrics) {
        expect(metric.left).toBeGreaterThanOrEqual(metric.cardLeft);
        expect(metric.right).toBeLessThanOrEqual(metric.cardRight);
        expect(metric.clippedWidth).toBe(false);
        expect(metric.clippedHeight).toBe(false);
        expect(metric.ellipsis).toBe(false);
        expect(metric.lines).toBeGreaterThan(1);
      }
    }
    await page.screenshot({ path: testInfo.outputPath(`notification-long-${width}.png`), fullPage: true });
    await page.waitForLoadState('networkidle');
  }
  expect(consoleErrors.errors).toEqual([]);
});
