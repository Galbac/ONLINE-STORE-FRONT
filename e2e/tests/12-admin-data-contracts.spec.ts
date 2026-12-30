import { openAdminSection } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';
import type { Page } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

async function login(page: Page) {
  await page.context().addInitScript(() => {
    if (window.top === window) localStorage.setItem('pobeda_cookie_consent', 'accepted');
  });
  await page.goto('/admin/login');
  await page.locator('[name=login]:visible').fill('+79990000001');
  await page.locator('[name=password]:visible').fill('StrongPassword123');
  const analytics = page.waitForResponse(response => new URL(response.url()).pathname === '/api/admin/dashboard/analytics');
  const orders = page.waitForResponse(response => new URL(response.url()).pathname === '/api/admin/orders' && new URL(response.url()).searchParams.get('limit') === '10');
  await page.locator('[type=submit]:visible').click();
  await page.waitForURL('**/admin/dashboard');
  await (await analytics).body();
  await (await orders).body();
  const token = await page.evaluate(() => localStorage.getItem('admin_access_token') || sessionStorage.getItem('admin_access_token'));
  return { Authorization: `Bearer ${token}` };
}

test('category tree and product, discount and promo choices include records beyond the first API page', async ({ page, consoleErrors }) => {
  test.setTimeout(90000);
  const headers = await login(page);
  const owned: number[] = [];
  const suffix = Date.now();
  try {
    const initial = await (await page.request.get('/api/admin/categories?include_deleted=false&limit=100', { headers })).json();
    for (let i = initial.total; i < 102; i++) {
      const created = await page.request.post('/api/admin/categories', { headers, data: { name: `Full category ${suffix}-${i}`, slug: `full-category-${suffix}-${i}` } });
      expect(created.status()).toBe(201);
      owned.push((await created.json()).id);
    }
    const all = await (await page.request.get('/api/admin/categories?include_deleted=false&limit=100&page=1', { headers })).json();
    const next = await (await page.request.get('/api/admin/categories?include_deleted=false&limit=100&page=2', { headers })).json();
    expect(next.items.length).toBeGreaterThan(0);
    const category = next.items[0];
    const products = await (await page.request.get('/api/admin/products?limit=100&page=2', { headers })).json();
    expect(products.items.length).toBeGreaterThan(0);
    const product = products.items[0];
    await page.goto('/admin/categories');
    const rows = page.locator('main:visible tbody tr');
    await page.getByLabel('Записей на странице').filter({ visible: true }).selectOption('100');
    await expect(rows).toHaveCount(all.items.length);
    await page.getByRole('button', { name: 'Следующая страница' }).click();
    await expect(rows).toHaveCount(next.items.length);
    await expect(rows).toContainText(next.items.map((item: { name: string }) => item.name));
    for (const route of ['/admin/products', '/admin/products/create']) {
      await page.goto(route);
      await expect(page.locator(`select[name=category_id] option[value="${category.id}"]`)).toHaveCount(1);
    }
    for (const route of ['/admin/discounts/create', '/admin/promo-codes/create']) {
      await page.goto(route);
      const picker = page.getByRole('dialog');
      for (const [field, item] of [['product_ids', product], ['category_ids', category]] as const) {
        if (field === 'category_ids' && route.includes('discounts')) {
          await page.locator('select[name=type]').selectOption('category');
        }
        await page.locator(`[data-offer-target="${field}"]`).click();
        const query = item.name.slice(0, 80);
        const found = page.waitForResponse(response => {
          const url = new URL(response.url());
          return url.pathname === (field === 'product_ids' ? '/api/admin/products' : '/api/admin/categories')
            && url.searchParams.get('q') === query.trim();
        });
        await picker.getByRole('searchbox').fill(query);
        expect((await found).status()).toBe(200);
        const choice = picker.locator(`input[type=checkbox][value="${item.id}"]`);
        await expect(choice).toBeVisible();
        await choice.check();
        await picker.getByRole('button', { name: /Готово · 1/ }).click();
        await expect(page.locator(`input[name=${field}][value="${item.id}"]`)).toHaveCount(1);
      }
    }
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    for (const id of owned) expect((await page.request.delete(`/api/admin/categories/${id}`, { headers })).status()).toBe(200);
  }
});

test('customer order history paginates through real API rows and preserves history on reload', async ({ page, consoleErrors }) => {
  const headers = await login(page);
  const expected = await (await page.request.get('/api/admin/users/3/orders?limit=10&page=2', { headers })).json();
  expect(expected.total).toBeGreaterThan(20);
  await page.goto('/admin/users/3');
  const history = await openAdminSection(page, 'История заказов');
  const navigation = page.getByRole('navigation', { name: 'Страницы заказов покупателя' });
  await navigation.getByRole('button', { name: 'Следующая страница', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('page') === '2');
  await openAdminSection(page, 'История заказов');
  await expect.poll(() => history.locator('tbody a[href]').evaluateAll(links => [...new Set(links.map(link => Number(link.getAttribute('href')?.split('/').pop())))].sort((a, b) => a - b))).toEqual(expected.items.map((item: { id: number }) => item.id).sort((a: number, b: number) => a - b));
  await page.waitForLoadState('networkidle');
  await page.reload();
  await openAdminSection(page, 'История заказов');
  await expect(history).toContainText('Страница 2');
  await navigation.getByRole('button', { name: 'Предыдущая страница', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('page') === '1');
  await page.goBack();
  await openAdminSection(page, 'История заказов');
  await expect(history).toContainText('Страница 2');
  expect(consoleErrors.errors).toEqual([]);
});

test('failed category sorting keeps the order confirmed by the API', async ({ page, consoleErrors }) => {
  await login(page);
  await page.goto('/admin/categories');
  const nodes = page.locator('main [draggable=true]');
  await expect(nodes.first()).toBeVisible();
  const before = await nodes.allTextContents();
  expect(before.length).toBeGreaterThan(1);
  await page.route('**/api/admin/categories/sort', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Сортировка временно недоступна' }) }));
  await page.getByRole('button', { name: /^Ниже — / }).first().click();
  await expect(page.getByText('Сортировка временно недоступна', { exact: true })).toBeVisible();
  expect(await nodes.allTextContents()).toEqual(before);
  await page.reload();
  await expect(nodes.first()).toBeVisible();
  expect(await nodes.allTextContents()).toEqual(before);
  expect(consoleErrors.errors).toEqual([]);
});
