import { openOrderPane } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';
import type { Page } from '@playwright/test';

// These tests compare UI rows with direct API responses. PWA lifecycle is tested separately.
test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pobeda_cookie_consent', 'accepted'));
});

test('admin exports accept the browser session and preserve explicit authorization', async ({ page }) => {
  await page.goto('/admin/login');
  await page.locator('[name=login]:visible').fill('+79990000001');
  await page.locator('[name=password]:visible').fill('StrongPassword123');
  await page.locator('[type=submit]:visible').click();
  await page.waitForURL(url => url.pathname === '/admin/dashboard');
  for (const path of ['/api/admin/products/export', '/api/admin/orders/export']) {
    const download = await page.request.get(path);
    expect(download.status()).toBe(200);
    expect((await download.body()).length).toBeGreaterThan(0);
    const rejected = await page.request.get(path, { headers: { Authorization: 'Bearer invalid-audit-token' } });
    expect(rejected.status()).toBe(401);
  }
});

async function expectRowsMatchApi(page: Page, path: string) {
  const token = (await page.context().cookies()).find(cookie => cookie.name === 'admin_access_token')?.value;
  expect(token).toBeTruthy();
  const query = new URL(page.url()).searchParams;
  query.set('limit', query.get('limit') ?? '10');
  const response = await page.request.get(`/api${path}?${query}`, { headers: { Authorization: `Bearer ${token}` } });
  expect(response.status()).toBe(200);
  const data: { items: { id: number }[]; total: number } = await response.json();
  const pattern = `^${path}/(\\d+)(?:/edit)?$`;
  await expect.poll(() => page.locator('tbody a[href]').evaluateAll((elements, source) => {
    const regex = new RegExp(source);
    return [...new Set(elements.map(element => regex.exec(element.getAttribute('href') || '')).filter(match => match !== null).map(match => Number(match![1])))].sort((a, b) => a - b);
  }, pattern)).toEqual(data.items.map(item => item.id).sort((a, b) => a - b));
  return data;
}

for (const { path, filter, value } of [
  { path: '/admin/products', filter: 'is_active', value: 'false' },
  { path: '/admin/orders', filter: 'delivery_type', value: 'pickup' },
  { path: '/admin/users', filter: 'is_blocked', value: 'false' },
]) {
  test(`${path}: filters, search, history and pagination agree with API`, async ({ page, consoleErrors }) => {
    await page.goto('/admin/login');
    await page.locator('[name=login]:visible').fill('+79990000001');
    await page.locator('[name=password]:visible').fill('StrongPassword123');
    await page.locator('[type=submit]:visible').click();
    await page.waitForURL('**/admin/dashboard');
    await page.waitForLoadState('networkidle');
    await page.goto(path);
    await expectRowsMatchApi(page, path);

    const showFilters = async () => {
      const toggle = page.getByRole('button', { name: /^(Открыть|Свернуть) фильтры$/ });
      if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') === 'false') {
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      }
    };
    await showFilters();
    if (path === '/admin/orders') {
      expect(await page.locator('select[name=delivery_type]:visible option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value))).toEqual(['', 'delivery', 'pickup']);
    }
    await page.locator(`select[name=${filter}]:visible`).selectOption(value);
    await page.waitForURL(url => url.searchParams.get(filter) === value);
    await expectRowsMatchApi(page, path);
    await expect(page.locator(`select[name=${filter}]:visible`)).toHaveValue(value);

    await page.locator('input[name=q]:visible').fill('audit-no-match-regression-987654321');
    await page.waitForURL(url => url.searchParams.has('q'));
    expect((await expectRowsMatchApi(page, path)).items).toEqual([]);
    await page.reload();
    await showFilters();
    await expect(page.locator('input[name=q]:visible')).toHaveValue('audit-no-match-regression-987654321');
    await page.goBack();
    await showFilters();
    await expect(page.locator('input[name=q]:visible')).toHaveValue('');
    await expectRowsMatchApi(page, path);
    await page.goForward();
    expect((await expectRowsMatchApi(page, path)).items).toEqual([]);

    await showFilters();
    await page.getByRole('link', { name: 'Сбросить фильтры', exact: true }).click();
    await page.waitForURL(url => url.pathname === path && !url.search);
    await expect(page.locator('form[method=get]:visible')).toHaveAttribute('aria-busy', 'false');
    await expectRowsMatchApi(page, path);
    await page.getByRole('button', { name: 'Следующая страница', exact: true }).click();
    await page.waitForURL(url => url.searchParams.get('page') === '2');
    await expectRowsMatchApi(page, path);
    if (path === '/admin/users' || path === '/admin/orders') {
      const detailPath = await page.locator(`tbody a[href^="${path}/"]`).first().getAttribute('href');
      expect(detailPath).toBeTruthy();
      await page.goto(detailPath!);
      const showEditor = async () => {
        if (path === '/admin/orders') return openOrderPane(page, 'Клиент');
        const toggle = page.locator('details:not([open]) > summary:visible').filter({ hasText: 'Редактирование' });
        if (await toggle.isVisible()) await toggle.click();
      };
      const save = page.getByRole('button', { name: 'Сохранить', exact: true });
      const expectSaveInBounds = async () => {
        await expect(save).toBeVisible();
        const box = await save.boundingBox();
        expect(box).toBeTruthy();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      };
      if (path === '/admin/orders') {
        const token = (await page.context().cookies()).find(cookie => cookie.name === 'admin_access_token')?.value;
        const detail = await page.request.get(`/api${detailPath}`, { headers: { Authorization: `Bearer ${token}` } });
        expect(detail.status()).toBe(200);
        const { order_number: number, status } = await detail.json();
        expect(number).toEqual(expect.any(String));
        expect(number.length).toBeGreaterThan(0);
        const editable = ['created', 'pending_payment', 'paid', 'new', 'confirmed', 'awaiting_confirmation', 'assembling', 'assembled', 'ready_for_pickup'].includes(status);
        const comments = page.locator('.shift-order [name=internal_comment]');
        for (let attempt = 0; attempt <= 5; attempt++) {
          if (attempt) await page.reload();
          await showEditor();
          await expect(page.locator('h1:visible')).toContainText(number);
          await expect(page.getByRole('heading', { name: 'Комментарии', exact: true })).toBeVisible();
          if (editable) {
            await expect(comments).toBeEditable();
            await expectSaveInBounds();
          } else {
            await expect(comments).toHaveCount(0);
            await expect(save).toHaveCount(0);
          }
        }
      } else {
        await showEditor();
        await expectSaveInBounds();
      }
    }
    expect(consoleErrors.errors).toEqual([]);
  });
}
