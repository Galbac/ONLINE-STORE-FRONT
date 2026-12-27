import { test, expect } from '../helpers/test-base';
import type { Page } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

async function checkRows(page: Page, route: string, headers: Record<string, string>) {
  await expect(page.locator('main form[method=get]:visible')).toBeVisible();
  const main = page.locator('main:visible');
  await expect(main).toHaveCount(1);
  const query = new URL(page.url()).searchParams;
  if (!query.has('limit')) query.set('limit', '10');
  const response = await page.request.get('/api' + route + '?' + query, { headers });
  expect(response.status()).toBe(200);
  const data: { items: { id: number }[]; total: number } = await response.json();
  await expect.poll(() => main.locator('tbody a[href]').evaluateAll((links, prefix) => {
    const pattern = new RegExp('^' + prefix + '/(\\d+)(?:/edit)?$');
    return [...new Set(links.map(link => pattern.exec(link.getAttribute('href') || '')).filter(match => match !== null).map(match => Number(match![1])))].sort((a, b) => a - b);
  }, route)).toEqual(data.items.map(item => item.id).sort((a, b) => a - b));
  await expect(main).toContainText(`${data.items.length} из ${data.total}`);
  return data;
}

for (const [resource, filter, value] of [
  ['staff', 'role', 'courier'],
  ['discounts', 'type', 'cart'],
  ['promo-codes', 'is_active', 'false'],
] as const) {
  const pending: { ids: number[]; headers: Record<string, string> } = { ids: [], headers: {} };
  test.afterEach(async ({ request }) => {
    for (const id of pending.ids) expect((await request.delete(`/api/admin/${resource}/${id}`, { headers: pending.headers })).status()).toBe(200);
    pending.ids = [];
  });
  test(`${resource}: combined filters, positive and empty searches, history and page two match API`, async ({ page, context, consoleErrors, baseURL }, testInfo) => {
    test.setTimeout(60000);
    const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
    expect(auth.status()).toBe(200);
    const token = (await auth.json()).access_token;
    const headers = { Authorization: `Bearer ${token}` };
    const route = '/admin/' + resource;
    const current = await (await page.request.get('/api' + route + '?limit=100', { headers })).json();
    const suffix = Date.now().toString();
    const prefix = `List coverage ${resource} ${suffix}`;
    const owned: number[] = [];
    pending.ids = owned;
    pending.headers = headers;
    {
      for (let index = 0; index < Math.max(1, 11 - current.total); index++) {
        const name = prefix + ' ' + index;
        const data = resource === 'staff'
          ? { name, phone: '+7988' + String((Number(suffix.slice(-7)) + index) % 10000000).padStart(7, '0'), password: 'StrongPassword123', role: 'courier', is_active: false }
          : resource === 'discounts'
            ? { name, type: 'cart', discount_type: 'percent', discount_value: '1', is_active: false }
            : { name, code: `LIST${suffix}${index}`, discount_type: 'percent', discount_value: '1', is_active: false };
        const created = await page.request.post('/api' + route, { headers, data });
        expect(created.status()).toBe(201);
        owned.push((await created.json()).id);
      }
      const origin = new URL(baseURL || 'http://localhost:3000').origin;
      await context.addCookies([{ name: 'admin_access_token', value: token, url: origin }]);
      await context.addInitScript(token => {
        if (window.top !== window) return;
        sessionStorage.setItem('admin_access_token', token);
        localStorage.setItem('pobeda_cookie_consent', 'accepted');
      }, token);
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      await checkRows(page, route, headers);
      const expand = page.getByRole('button', { name: 'Открыть фильтры', exact: true });
      if (await expand.isVisible()) {
        await expand.click();
        await expect(page.getByRole('button', { name: 'Свернуть фильтры', exact: true })).toHaveAttribute('aria-expanded', 'true');
      }
      await page.locator(`select[name=${filter}]`).selectOption(value);
      await page.waitForURL(url => url.searchParams.get(filter) === value);
      await checkRows(page, route, headers);
      if (filter !== 'is_active') {
        await page.locator('select[name=is_active]').selectOption('false');
        await page.waitForURL(url => url.searchParams.get('is_active') === 'false');
        await checkRows(page, route, headers);
      }
      await page.locator('input[name=q]:visible').fill(prefix);
      await page.waitForURL(url => url.searchParams.get('q') === prefix);
      expect((await checkRows(page, route, headers)).items.map(item => item.id).sort((a, b) => a - b)).toEqual([...owned].sort((a, b) => a - b));
      await page.locator('input[name=q]:visible').fill('audit-no-such-record-' + suffix);
      await page.waitForURL(url => url.searchParams.get('q')?.startsWith('audit-no-such-record-') === true);
      expect((await checkRows(page, route, headers)).items).toEqual([]);
      await page.goBack();
      await page.waitForURL(url => url.searchParams.get('q') === prefix);
      await expect(page.locator('input[name=q]:visible')).toHaveValue(prefix);
      await checkRows(page, route, headers);
      await page.goForward();
      await page.waitForURL(url => url.searchParams.get('q') === 'audit-no-such-record-' + suffix);
      expect((await checkRows(page, route, headers)).items).toEqual([]);
      await page.getByRole('link', { name: 'Сбросить фильтры', exact: true }).click();
      await page.waitForURL(url => url.pathname === route && !url.search);
      await checkRows(page, route, headers);
      await page.getByRole('button', { name: 'Следующая страница', exact: true }).click();
      await page.waitForURL(url => url.searchParams.get('page') === '2');
      expect((await checkRows(page, route, headers)).items.length).toBeGreaterThan(0);
      await page.reload();
      await checkRows(page, route, headers);
      await page.screenshot({ path: testInfo.outputPath('filtered-list-page-two.png'), fullPage: true });
      expect(consoleErrors.errors).toEqual([]);
    }
  });
}
