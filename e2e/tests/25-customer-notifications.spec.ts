import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });
const notices = Array.from({ length: 21 }, (_, index) => ({ id: 90000 + index, type: index % 2 ? 'payment' : 'order', title: `Audit notice ${index + 1}`, message: `Audit notification body ${index + 1}`, is_read: true, read_at: '2026-11-28T12:00:00+03:00', created_at: '2026-11-28T12:00:00+03:00' }));

test.beforeEach(async ({ page, context, baseURL }) => {
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token;
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => { if (top === window) { localStorage.setItem('access_token', token); localStorage.setItem('pobeda_cookie_consent', 'accepted'); localStorage.setItem('pwa_dismissed', String(Date.now())); } }, token);
  await context.route('**/api/notifications/read-all', route => route.fulfill({ json: { updated_count: 0 } }));
  await context.route('**/api/notifications?*', route => {
    const params = new URL(route.request().url()).searchParams;
    const page = Number(params.get('page') || 1);
    const filtered = params.get('unread_only') === 'true' ? [] : params.get('type') ? notices.filter(item => item.type === params.get('type')) : notices;
    return route.fulfill({ json: { items: filtered.slice((page - 1) * 20, page * 20), total: filtered.length, unread_count: 0, page, limit: 20, pages: Math.ceil(filtered.length / 20) } });
  });
});

test('notification pages preserve direct links and browser history; errors offer retry without a false empty state', async ({ page }, testInfo) => {
  await page.goto('/profile/notifications');
  await expect(page.getByText('Audit notice 20', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Страницы уведомлений' }).getByRole('button', { name: 'Следующая страница', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('page') === '2');
  await expect(page.getByText('Audit notice 21', { exact: true })).toBeVisible();
  await expect(page.getByText('Audit notice 20', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('Audit notice 21', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Заказы', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('filter') === 'order' && !url.searchParams.has('page'));
  await expect(page.getByText('Audit notice 1', { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByText('Audit notice 21', { exact: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('tab', { name: 'Заказы', exact: true })).toHaveAttribute('aria-selected', 'true');
  let failed = true;
  await page.route('**/api/notifications?*', async route => {
    if (failed) await route.fulfill({ status: 503, json: { detail: 'Audit notifications unavailable' } });
    else await route.fallback();
  });
  await page.getByRole('tab', { name: 'Оплата', exact: true }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Audit notifications unavailable');
  await expect(page.getByText('Уведомлений пока нет', { exact: true })).toHaveCount(0);
  failed = false;
  await page.getByRole('button', { name: 'Повторить загрузку уведомлений', exact: true }).click();
  await expect(page.getByText('Audit notice 2', { exact: true })).toBeVisible();
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('notification-list-recovered.png'), fullPage: true });
});

test('notification tabs support arrows, Home and End with the selected filter reflected in API requests', async ({ page }) => {
  await page.goto('/profile/notifications');
  const all = page.getByRole('tab', { name: 'Все', exact: true });
  await all.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Непрочитанные', exact: true })).toBeFocused();
  await expect(page.getByText('Все уведомления прочитаны', { exact: true })).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'От магазина', exact: true })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(all).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('tab', { name: 'От магазина', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('tab', { name: 'Доставка', exact: true })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Доставка', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('tab', { name: 'Оплата', exact: true })).toBeFocused();
  await expect(page.getByText('Audit notice 2', { exact: true })).toBeVisible();
  await expect(page.getByText('Audit notice 1', { exact: true })).toHaveCount(0);
});
