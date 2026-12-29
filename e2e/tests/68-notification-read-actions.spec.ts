import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page, context, baseURL }) => {
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, token);
});

test('reading reports errors and retries; read all includes notifications beyond the current page', async ({ page, context, consoleErrors }, testInfo) => {
  test.setTimeout(90_000);
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const notices = Array.from({ length: 21 }, (_, index) => ({ id: 980000 + index, type: 'order_status', title: `Read action ${index + 1}`, message: `Notification body ${index + 1}`, is_read: false, read_at: null as string | null, created_at: '2026-11-28T12:00:00+03:00' }));
    let failSingle = true;
    let failAll = true;
    let allCalls = 0;
    let singleCalls = 0;
    await context.route('**/api/notifications/unread-count', route => route.fulfill({ json: { unread_count: notices.filter(item => !item.is_read).length } }));
    await context.route('**/api/notifications/read-all', route => {
      allCalls++;
      expect(route.request().postData()).toBeNull();
      if (failAll) return route.fulfill({ status: 503, json: { detail: 'Все уведомления: попробуйте снова' } });
      const updated_count = notices.filter(item => !item.is_read).length;
      notices.forEach(item => { item.is_read = true; item.read_at = '2026-11-28T13:00:00+03:00'; });
      return route.fulfill({ json: { updated_count } });
    });
    await context.route('**/api/notifications/*/read', route => {
      singleCalls++;
      if (failSingle) return route.fulfill({ status: 503, json: { detail: 'Одно уведомление: попробуйте снова' } });
      const id = Number(new URL(route.request().url()).pathname.split('/').at(-2));
      const item = notices.find(item => item.id === id)!;
      item.is_read = true;
      item.read_at = '2026-11-28T13:00:00+03:00';
      return route.fulfill({ json: item });
    });
    await context.route('**/api/notifications?*', route => {
      const params = new URL(route.request().url()).searchParams;
      const currentPage = Number(params.get('page') || 1);
      const filtered = notices.filter(item => params.get('unread_only') !== 'true' || !item.is_read);
      return route.fulfill({ json: { items: filtered.slice((currentPage - 1) * 20, currentPage * 20), total: filtered.length, unread_count: notices.filter(item => !item.is_read).length, page: currentPage, limit: 20, pages: Math.ceil(filtered.length / 20) } });
    });
    await page.goto('/profile/notifications');
    await expect(page.getByText('Read action 20', { exact: true })).toBeVisible();
    expect(allCalls).toBe(0);
    await page.getByRole('button', { name: 'Отметить как прочитанное', exact: true }).first().click();
    await expect(page.locator('main [role=alert]')).toContainText('Одно уведомление: попробуйте снова');
    await expect(page.getByRole('button', { name: 'Отметить как прочитанное', exact: true })).toHaveCount(20);
    expect(notices.filter(item => !item.is_read)).toHaveLength(21);
    await page.screenshot({ path: testInfo.outputPath(`${width}-single-error.png`), fullPage: true });
    failSingle = false;
    await page.getByRole('button', { name: 'Отметить как прочитанное', exact: true }).first().click();
    await expect(page.getByRole('button', { name: 'Отметить как прочитанное', exact: true })).toHaveCount(19);
    await expect(page.locator('main [role=alert]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Прочитать все', exact: true }).click();
    await expect(page.locator('main [role=alert]')).toContainText('Все уведомления: попробуйте снова');
    expect(notices.filter(item => !item.is_read)).toHaveLength(20);
    expect(allCalls).toBe(1);
    expect(singleCalls).toBe(2);
    await page.screenshot({ path: testInfo.outputPath(`${width}-all-error.png`), fullPage: true });
    failAll = false;
    await page.getByRole('button', { name: 'Прочитать все', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Прочитать все', exact: true })).toBeDisabled();
    await expect(page.locator('main [role=alert]')).toHaveCount(0);
    expect(notices.filter(item => !item.is_read)).toHaveLength(0);
    expect(allCalls).toBe(2);
    expect(singleCalls).toBe(2);
    await page.getByRole('navigation', { name: 'Страницы уведомлений' }).getByRole('button', { name: 'Следующая страница', exact: true }).click();
    await expect(page.getByText('Read action 21', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Отметить как прочитанное', exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('Read action 21', { exact: true })).toBeVisible();
    await page.getByRole('tab', { name: 'Непрочитанные', exact: true }).click();
    await expect(page.getByText('Все уведомления прочитаны', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`${width}-all-read.png`), fullPage: true });
    await context.unroute('**/api/notifications?*');
    await context.unroute('**/api/notifications/*/read');
    await context.unroute('**/api/notifications/read-all');
    await context.unroute('**/api/notifications/unread-count');
  }
  expect(consoleErrors.errors).toEqual([]);
});

test('retry after a failed automatic read repeats the mutation before loading the list', async ({ page, context }) => {
  let fail = true;
  const requests: (number[] | 'list')[] = [];
  const first = { id: 101, type: 'order_status', title: 'Первое уведомление', message: 'Получено при входе',
    is_read: false, read_at: null as string | null, created_at: '2026-11-28T12:00:00+03:00' };
  const notices = [first];
  await context.route('**/api/notifications/read-all', route => {
    requests.push(route.request().postDataJSON());
    if (fail) return route.fulfill({ status: 503, json: { detail: 'Чтение при входе недоступно' } });
    first.is_read = true;
    first.read_at = '2026-11-28T12:01:00+03:00';
    return route.fulfill({ json: { updated_count: 1 } });
  });
  await context.route('**/api/notifications?*', route => {
    requests.push('list');
    return route.fulfill({ json: { items: notices, total: notices.length, unread_count: notices.filter(item => !item.is_read).length, page: 1, limit: 20, pages: 1 } });
  });
  await page.goto('/profile/notifications');
  await expect(page.locator('main [role=alert]')).toContainText('Чтение при входе недоступно');
  expect(requests).toEqual(['list', [101]]);
  await expect(page.getByText(first.title, { exact: true })).toBeVisible();
  notices.unshift({ ...first, id: 102, title: 'Следующее уведомление' });
  fail = false;
  await page.getByRole('button', { name: 'Повторить загрузку уведомлений', exact: true }).click();
  await expect(page.getByText('Следующее уведомление', { exact: true })).toBeVisible();
  expect(requests).toEqual(['list', [101], [101], 'list']);
  await expect(page.locator('main [role=alert]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Отметить как прочитанное', exact: true })).toHaveCount(1);
});
