import { openAdminSection } from '../helpers/admin-section';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('product gallery uploads, keeps confirmed order after a failed sort and persists the new main image', async ({ page, context }) => {
  test.setTimeout(60000);
  await context.addInitScript(() => { if (window.top === window) localStorage.setItem('pobeda_cookie_consent', 'accepted'); });
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  const headers = { Authorization: `Bearer ${(await auth.json()).access_token}` };
  const category = (await (await page.request.get('/api/categories')).json()).items[0];
  const suffix = Date.now().toString();
  const created = await page.request.post('/api/admin/products', { headers, data: {
    name: `Gallery ${suffix}`, slug: `gallery-${suffix}`, category_id: category.id,
    price: '100', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 10, low_stock_threshold: 0,
  } });
  expect(created.status()).toBe(201);
  const product = await created.json();
  const files: number[] = [];
  try {
    await page.goto('/admin/login?next=' + encodeURIComponent('/admin/products/' + product.id));
    await page.locator('[name=login]:visible').fill('+79990000001');
    await page.locator('[name=password]:visible').fill('StrongPassword123');
    await page.locator('[type=submit]:visible').click();
    await page.waitForURL('**/admin/products/' + product.id);
    await page.waitForLoadState('networkidle');
    await openAdminSection(page, 'Изображения');
    const form = page.locator('main:visible form').filter({ has: page.locator('[name=slug]') });
    const input = form.locator('input[type=file]');
    await expect(input).toBeEnabled();
    const png = await readFile(path.resolve(__dirname, '../../public/icons/icon-192x192.png'));
    await input.setInputFiles([
      { name: 'first.png', mimeType: 'image/png', buffer: png },
      { name: 'second.png', mimeType: 'image/png', buffer: png },
    ]);
    await expect(form.getByText('second.png', { exact: true })).toBeVisible();
    const getProduct = () => page.request.get(`/api/admin/products/${product.id}`, { headers }).then(response => response.json());
    const beforeUpload = await getProduct();
    const changedFields: string[] = [];
    page.on('request', request => {
      const pathname = new URL(request.url()).pathname;
      if (request.method() === 'PATCH' && [`/api/admin/products/${product.id}`, `/api/admin/products/${product.id}/availability`].includes(pathname)) {
        changedFields.push(pathname);
      }
    });
    const previews = form.locator('div[style*="background-image"]');
    let uploadAttempts = 0;
    const uploadRoute = `**/api/admin/products/${product.id}/images`;
    await page.route(uploadRoute, route => ++uploadAttempts === 2
      ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Второе изображение временно не загружается' }) })
      : route.continue());
    await form.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(form.getByRole('alert')).toContainText('Второе изображение временно не загружается');
    expect((await getProduct()).images).toHaveLength(1);
    await expect(previews).toHaveCount(1);
    await expect(form.getByText('first.png', { exact: true })).toHaveCount(0);
    await expect(form.getByText('second.png', { exact: true })).toBeVisible();
    await page.unroute(uploadRoute);
    const retried = page.waitForResponse(r => r.request().method() === 'POST'
      && new URL(r.url()).pathname === '/api/admin/products/' + product.id + '/images');
    await form.getByRole('button', { name: 'Сохранить', exact: true }).click();
    expect((await retried).status()).toBe(201);
    await expect(previews).toHaveCount(2);
    await expect(form.locator('button[data-quick-save]')).toBeDisabled();
    await expect(page.getByText('Товар обновлен.', { exact: true })).toHaveCount(0);
    const saved = await getProduct();
    expect(changedFields).toEqual([]);
    expect(saved.seo).toEqual(beforeUpload.seo);
    expect(saved.is_available).toBe(beforeUpload.is_available);
    expect(saved.images).toHaveLength(2);
    files.push(...saved.images.map((image: { file_id: number }) => image.file_id));
    expect(files.every(id => Number.isSafeInteger(id) && id > 0)).toBe(true);
    expect((await page.request.delete(`/api/admin/uploads/${files[0]}`, { headers })).status()).toBe(409);
    expect(await previews.first().getAttribute('style')).toContain(saved.images[0].url);
    await openAdminSection(page, 'Основное');
    const description = form.locator('[name=description]');
    const original = await description.inputValue();
    const draft = 'Новое описание без сохранения';
    await description.fill(draft);
    await openAdminSection(page, 'Изображения');
    for (const order of [[1, 0], [0, 1]] as const) {
      const external = await page.request.patch(`/api/admin/products/${product.id}/images/sort`, {
        headers,
        data: {
          images: order.map((index, position) => ({
            image_id: saved.images[index].id, is_main: position === 0, sort_order: position + 1,
          })),
        },
      });
      expect(external.status()).toBe(200);
      await expect.poll(() => previews.first().getAttribute('style')).toContain(saved.images[order[0]].url);
      await expect(description).toHaveValue(draft);
    }
    await openAdminSection(page, 'Основное');
    await description.fill(original);
    await openAdminSection(page, 'Изображения');
    await expect(form.locator('button[data-quick-save]')).toBeDisabled();
    const sortRoute = `**/api/admin/products/${product.id}/images/sort`;
    await page.route(sortRoute, route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Сортировка временно недоступна' }) }));
    await form.getByRole('button', { name: 'Ниже', exact: true }).first().click();
    await expect(form.getByText('Сортировка временно недоступна', { exact: true })).toBeVisible();
    expect(await previews.first().getAttribute('style')).toContain(saved.images[0].url);
    expect((await getProduct()).images.map((image: { id: number }) => image.id)).toEqual(saved.images.map((image: { id: number }) => image.id));
    await page.unroute(sortRoute);
    const sorted = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === `/api/admin/products/${product.id}/images/sort`);
    await form.getByRole('button', { name: 'Ниже', exact: true }).first().click();
    expect((await sorted).status()).toBe(200);
    await expect.poll(() => previews.first().getAttribute('style')).toContain(saved.images[1].url);
    await page.reload();
    await openAdminSection(page, 'Изображения');
    await expect.poll(() => previews.first().getAttribute('style')).toContain(saved.images[1].url);
    const publicProduct = await (await page.request.get(`/api/products/${product.id}`)).json();
    expect(publicProduct.images[0].url).toBe(saved.images[1].url);
    const firstCard = previews.first().locator('..');
    const deleted = page.waitForResponse(response => response.request().method() === 'DELETE' && new URL(response.url()).pathname === `/api/admin/products/${product.id}/images/${saved.images[1].id}`);
    await firstCard.getByRole('button', { name: 'Удалить', exact: true }).click();
    const confirmPhoto = page.getByRole('dialog', { name: /^Удалить фото товара/ });
    await expect(confirmPhoto).toContainText('Следующее фото станет главным');
    await expect(confirmPhoto.getByRole('img', { name: 'Выбранное фото' })).toHaveAttribute('style', /background-image/);
    await confirmPhoto.getByRole('button', { name: 'Отмена' }).click();
    await expect(previews).toHaveCount(2);
    expect((await getProduct()).images[0].id).toBe(saved.images[1].id);
    await firstCard.getByRole('button', { name: 'Удалить', exact: true }).click();
    await confirmPhoto.getByRole('button', { name: 'Удалить', exact: true }).click();
    expect((await deleted).status()).toBe(200);
    await expect(previews).toHaveCount(1);
    await expect.poll(async () => (await page.request.get(`/api/uploads/${files[1]}`, { headers })).status()).toBe(404);
    await page.reload();
    await openAdminSection(page, 'Изображения');
    const remaining = await getProduct();
    expect(remaining.images).toHaveLength(1);
    expect(remaining.images[0].id).toBe(saved.images[0].id);
    expect(remaining.images[0].is_main).toBe(true);
    const fileRoute = `**/api/admin/uploads/${files[0]}`;
    await page.route(fileRoute, route => route.request().method() === 'DELETE'
      ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Хранилище временно недоступно' }) })
      : route.continue());
    await previews.first().locator('..').getByRole('button', { name: 'Удалить', exact: true }).click();
    await expect(confirmPhoto).toContainText('У товара не останется фотографий');
    await confirmPhoto.getByRole('button', { name: 'Удалить', exact: true }).click();
    await expect(previews).toHaveCount(0);
    await expect(form.getByRole('alert')).toContainText(`не удалось удалить файл #${files[0]}`);
    expect((await page.request.get(`/api/uploads/${files[0]}`, { headers })).status()).toBe(200);
    await page.unroute(fileRoute);
    await page.goto('/admin/uploads');
    await page.locator('main:visible').getByPlaceholder('Имя файла').fill('first.png');
    await page.locator('main:visible').getByRole('button', { name: new RegExp('first.png № ' + files[0] + ' ') }).click();
    await page.getByRole('button', { name: 'Удалить файл', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: /Удалить файл из хранилища/ });
    await dialog.getByRole('button', { name: 'Удалить', exact: true }).click();
    await expect.poll(async () => (await page.request.get(`/api/uploads/${files[0]}`, { headers })).status()).toBe(404);
  } finally {
    const remaining = await (await page.request.get(`/api/admin/products/${product.id}`, { headers })).json();
    const cleanupFiles = new Set<number>([...files, ...(remaining.images ?? []).map((image: { file_id: number }) => image.file_id)]);
    for (const image of remaining.images ?? []) await page.request.delete(`/api/admin/products/${product.id}/images/${image.id}`, { headers });
    for (const id of cleanupFiles) {
      const removed = await page.request.delete(`/api/admin/uploads/${id}`, { headers });
      expect([200, 404]).toContain(removed.status());
    }
    await page.request.delete(`/api/admin/products/${product.id}`, { headers });
  }
});
