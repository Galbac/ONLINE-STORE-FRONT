import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page, context, baseURL }) => {
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token as string;
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }, { name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => { sessionStorage.setItem('admin_access_token', token); localStorage.setItem('access_token', token); localStorage.setItem('pobeda_cookie_consent', 'accepted'); localStorage.setItem('pwa_dismissed', String(Date.now())); }, token);
  page.on('dialog', dialog => dialog.accept());
});

test('category saves retain SEO, description and real product counts; either or both SEO fields can be cleared and reloaded', async ({ page, consoleErrors }, testInfo) => {
  test.setTimeout(90_000);
  await page.goto('/admin/categories');
  const accessToken = await page.evaluate(() => sessionStorage.getItem('admin_access_token'));
  const headers = { Authorization: `Bearer ${accessToken}` };
  const suffix = String(Date.now());
  const name = `Category contract UI ${suffix}`;
  const slug = `category-contract-ui-${suffix}`;
  const form = page.locator('main form').filter({ has: page.locator('[name=meta_title]') });
  let categoryId: number | undefined;
  let productId: number | undefined;
  try {
    await form.locator('[name=name]').fill(name);
    await form.locator('[name=slug]').fill(slug);
    await form.locator('[name=description]').fill('Описание сохраняется вместе с категорией');
    await form.locator('[name=meta_title]').fill('Сохранённый SEO заголовок');
    await form.locator('[name=meta_description]').fill('Сохранённое SEO описание');
    const created = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/admin/categories');
    await form.getByRole('button', { name: 'Сохранить', exact: true }).click();
    const createdResponse = await created;
    expect(createdResponse.status()).toBe(201);
    const saved = await createdResponse.json();categoryId = saved.id;
    expect(saved.seo).toEqual({ meta_title: 'Сохранённый SEO заголовок', meta_description: 'Сохранённое SEO описание' });
    await expect(form.locator('[name=meta_title]')).toHaveValue('Сохранённый SEO заголовок');
    await expect(form.locator('[name=description]')).toHaveValue('Описание сохраняется вместе с категорией');
    const product = await page.request.post('/api/admin/products', { headers, data: { name: 'Category contract product '+suffix, slug: 'category-contract-product-'+suffix, category_id: categoryId, price: 100, stock_quantity: 10, unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, low_stock_threshold: 0 } });
    expect(product.status()).toBe(201);productId = (await product.json()).id;
    await page.reload();
    const row = page.locator('tbody tr').filter({ has: page.getByText(slug, { exact: true }) });
    const edit = page.getByRole('button', { name: 'Редактировать '+name, exact: true });
    await expect(edit).toHaveCount(1);await edit.click();
    await expect(form.locator('[name=meta_title]')).toHaveValue('Сохранённый SEO заголовок');
    await expect(row.locator('td').nth(2)).toHaveText('1');
    for (const clearBoth of [false, true]) {
      await form.locator('[name=meta_title]').fill('');
      if (clearBoth) await form.locator('[name=meta_description]').fill('');
      const changed = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === `/api/admin/categories/${categoryId}`);
      await form.getByRole('button', { name: 'Сохранить', exact: true }).click();
      const response = await changed;expect(response.status()).toBe(200);
      const body = await response.json();
      expect(body.products_count).toBe(1);
      expect(body.description).toBe('Описание сохраняется вместе с категорией');
      expect(body.seo?.meta_title ?? null).toBeNull();
      expect(body.seo?.meta_description ?? null).toBe(clearBoth ? null : 'Сохранённое SEO описание');
      expect(response.request().postDataJSON().seo).toEqual({ meta_title: null, meta_description: clearBoth ? null : 'Сохранённое SEO описание' });
      await expect(row.locator('td').nth(2)).toHaveText('1');
      await page.reload();await expect(edit).toHaveCount(1);await edit.click();
      await expect(form.locator('[name=meta_title]')).toHaveValue('');
      await expect(form.locator('[name=meta_description]')).toHaveValue(clearBoth ? '' : 'Сохранённое SEO описание');
      await expect(row.locator('td').nth(2)).toHaveText('1');
    }
    await page.screenshot({ path: testInfo.outputPath('category-seo-cleared-count-preserved.png'), fullPage: true });
    expect((await page.request.delete(`/api/admin/products/${productId}`, { headers })).status()).toBe(200);productId = undefined;
    const deleted = page.waitForResponse(response => response.request().method() === 'DELETE' && new URL(response.url()).pathname === `/api/admin/categories/${categoryId}`);
    await form.getByRole('button', { name: 'Удалить категорию', exact: true }).click();
    expect((await deleted).status()).toBe(200);categoryId = undefined;
    await expect(row).toHaveCount(0);
  } finally {
    if (productId !== undefined) expect((await page.request.delete(`/api/admin/products/${productId}`, { headers })).status()).toBe(200);
    if (categoryId !== undefined) expect((await page.request.delete(`/api/admin/categories/${categoryId}`, { headers })).status()).toBe(200);
  }
  expect(consoleErrors.errors).toEqual([]);
});

test('a one-character category name and maximum admin slug work in the client catalog and product filter', async ({ page, consoleErrors }, testInfo) => {
  await page.goto('/admin/categories');
  const token = await page.evaluate(() => sessionStorage.getItem('admin_access_token'));
  const headers = { Authorization: `Bearer ${token}` };
  const slug = `category-contract-long-${Date.now()}-`.padEnd(200, 'x');
  const form = page.locator('main form').filter({ has: page.locator('[name=meta_title]') });
  let categoryId: number | undefined;
  try {
    await form.locator('[name=name]').fill('Я');
    await form.locator('[name=slug]').fill(slug);
    const created = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/admin/categories');
    await form.getByRole('button', { name: 'Сохранить', exact: true }).click();
    const response = await created;expect(response.status()).toBe(201);categoryId = (await response.json()).id;
    const detail = await page.request.get('/api/categories/slug/'+slug);
    expect(detail.status()).toBe(200);expect((await detail.json()).name).toBe('Я');
    const products = await page.request.get('/api/products?category_slug='+slug);
    expect(products.status()).toBe(200);expect((await products.json()).items).toEqual([]);
    await page.goto('/catalog/'+slug);
    await expect(page.getByRole('heading', { level: 1, name: 'Я', exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Я', exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('maximum-category-slug-client.png'), fullPage: true });
  } finally {
    if (categoryId !== undefined) expect((await page.request.delete(`/api/admin/categories/${categoryId}`, { headers })).status()).toBe(200);
  }
  expect(consoleErrors.errors).toEqual([]);
});

test('invalid category sort order is rejected visibly without silently saving zero', async ({ page, consoleErrors }, testInfo) => {
  await page.goto('/admin/categories');
  const token = await page.evaluate(() => sessionStorage.getItem('admin_access_token'));
  const headers = { Authorization: `Bearer ${token}` };
  const suffix = String(Date.now());
  const form = page.locator('main form').filter({ has: page.locator('[name=meta_title]') });
  await form.locator('[name=name]').fill('Category sort boundary '+suffix);
  await form.locator('[name=slug]').fill('category-sort-boundary-'+suffix);
  let posts = 0;
  page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/admin/categories') posts++; });
  for (const value of ['abc', '-1', '1.5', '2147483648']) {
    await form.locator('[name=sort_order]').fill(value);
    await form.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(form.getByRole('alert')).toBeInViewport();
    await expect(form.getByRole('alert')).toContainText('Порядок сортировки должен быть целым числом от 0 до 2147483647.');
    await expect(form.locator('[name=sort_order]')).toHaveValue(value);
    expect(posts).toBe(0);
  }
  await page.screenshot({ path: testInfo.outputPath('invalid-category-sort-order.png'), fullPage: true });
  let categoryId: number | undefined;
  try {
    await form.locator('[name=sort_order]').fill('2147483647');
    let rejectNextPost = true;
    await page.route('**/api/admin/categories', async route => {
      if (route.request().method() === 'POST' && rejectNextPost) {
        rejectNextPost = false;
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Категории временно недоступны' }) });
      } else {
        await route.continue();
      }
    });
    const rejected = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/admin/categories');
    await form.getByRole('button', { name: 'Сохранить', exact: true }).click();
    expect((await rejected).status()).toBe(503);
    await expect(form.getByRole('alert')).toBeInViewport();
    await expect(form.getByRole('alert')).toContainText('Категории временно недоступны');
    await expect(form.locator('[name=sort_order]')).toHaveValue('2147483647');
    await expect(form.locator('[name=name]')).toHaveValue('Category sort boundary '+suffix);
    expect(posts).toBe(1);
    const created = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/admin/categories');
    await form.getByRole('button', { name: 'Сохранить', exact: true }).click();
    const response = await created;expect(response.status()).toBe(201);
    const body = await response.json();categoryId = body.id;
    expect(body.sort_order).toBe(2147483647);expect(posts).toBe(2);
    await expect(form.getByRole('alert')).toHaveCount(0);
    const detail = await page.request.get(`/api/admin/categories/${categoryId}`, { headers });
    expect(detail.status()).toBe(200);expect((await detail.json()).sort_order).toBe(2147483647);
  } finally {
    if (categoryId !== undefined) expect((await page.request.delete(`/api/admin/categories/${categoryId}`, { headers })).status()).toBe(200);
  }
  expect(consoleErrors.errors).toEqual([]);
});
