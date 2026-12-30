import { openAdminSection } from '../helpers/admin-section';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('product images reject damaged files visibly, recover with real WebP and delete cleanly', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(120_000);
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token;
  const headers = { Authorization: `Bearer ${token}` };
  const png = await readFile(path.resolve(__dirname, '../../public/icons/icon-192x192.png'));
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
  const category = (await (await page.request.get('/api/categories')).json()).items[0];
  const stamp = Date.now();
  const created = await page.request.post('/api/admin/products', { headers, data: {
    name: `Image validation ${stamp}`, slug: `image-validation-${stamp}`, category_id: category.id,
    price: '100', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 3, low_stock_threshold: 0,
  } });
  expect(created.status()).toBe(201);
  const product = await created.json();
  const files = new Set<number>();
  // A catalog event refreshes the open product, then its stores. Check both before navigating away.
  const liveUpdate = async (imageCount: number) => {
    const refreshed = (suffix: string) => page.waitForResponse(response =>
      response.request().method() === 'GET' && new URL(response.url()).pathname === `/api/admin/products/${product.id}${suffix}`);
    const [detail, stores] = await Promise.all([refreshed(''), refreshed('/stores')]);
    expect(detail.status()).toBe(200);
    expect((await detail.json()).images).toHaveLength(imageCount);
    expect(stores.status()).toBe(200);
    expect(await stores.finished()).toBeNull();
  };
  const getProduct = () => page.request.get(`/api/admin/products/${product.id}`, { headers }).then(response => response.json());
  try {
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(`/admin/products/${product.id}`);
      await openAdminSection(page, 'Изображения');
      const form = page.locator('main:visible form').filter({ has: page.locator('[name=slug]') });
      const previews = form.locator('div[style*="background-image"]');
      const input = form.locator('input[type=file]');
      for (const invalid of [
        { name: 'wrong.txt', buffer: png, detail: 'Неподдерживаемое расширение файла' },
        { name: 'corrupt.png', buffer: Buffer.from('\x89PNG\r\n\x1a\ncorrupt', 'latin1'), detail: 'Файл повреждён или не является изображением' },
      ]) {
        await input.setInputFiles({ name: invalid.name, mimeType: 'image/png', buffer: invalid.buffer });
        const upload = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/admin/products/${product.id}/images`);
        await form.getByRole('button', { name: 'Сохранить', exact: true }).click();
        const response = await upload;
        expect(response.status()).toBe(400);
        expect((await response.json()).detail).toBe(invalid.detail);
        await expect(form.getByRole('alert')).toHaveText(invalid.detail);
        await expect(previews).toHaveCount(0);
        expect((await getProduct()).images).toHaveLength(0);
        await expect(form.getByText(invalid.name, { exact: true })).toBeVisible();
        await page.screenshot({ path: testInfo.outputPath(`${width}-${invalid.name}-error.png`), fullPage: true });
      }
      await expect(page.locator('html')).toHaveAttribute('data-live', '1');
      await expect(page.locator('#store-availability form')).toBeAttached();
      await input.setInputFiles({ name: 'valid.png', mimeType: 'image/png', buffer: png });
      const upload = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/admin/products/${product.id}/images`);
      await Promise.all([liveUpdate(1), form.getByRole('button', { name: 'Сохранить', exact: true }).click()]);
      const response = await upload;
      expect(response.status()).toBe(201);
      const image = await response.json();
      files.add(image.file_id);
      await expect(previews).toHaveCount(1);
      await expect(form.getByRole('alert')).toHaveCount(0);
      const media = await page.request.get(image.url);
      expect(media.status()).toBe(200);
      expect(media.headers()['content-type']).toContain('image/webp');
      const bytes = await media.body();
      expect(bytes.subarray(0, 4).toString()).toBe('RIFF');
      expect(bytes.subarray(8, 12).toString()).toBe('WEBP');
      expect(await previews.evaluate(async (element, url) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        return image.naturalWidth === 192 && image.naturalHeight === 192 && getComputedStyle(element).backgroundImage.includes(url);
      }, image.url)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`${width}-valid-webp.png`), fullPage: true });
      await page.reload();
      await openAdminSection(page, 'Изображения');
      await expect(previews).toHaveCount(1);
      const publicProduct = await (await page.request.get(`/api/products/${product.id}`)).json();
      expect(publicProduct.images[0].url).toBe(image.url);
      await previews.locator('..').getByRole('button', { name: 'Удалить', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: /^Удалить фото товара/ });
      await expect(dialog).toContainText('У товара не останется фотографий');
      await expect(dialog.getByRole('img', { name: 'Выбранное фото' })).toHaveAttribute('style', /background-image/);
      await expect(page.locator('html')).toHaveAttribute('data-live', '1');
      await expect(page.locator('#store-availability form')).toBeAttached();
      await Promise.all([liveUpdate(0), dialog.getByRole('button', { name: 'Удалить', exact: true }).click()]);
      await expect(previews).toHaveCount(0);
      await expect.poll(async () => (await page.request.get(`/api/uploads/${image.file_id}`, { headers })).status()).toBe(404);
      expect((await getProduct()).images).toHaveLength(0);
      await page.screenshot({ path: testInfo.outputPath(`${width}-deleted.png`), fullPage: true });
    }
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    for (const image of (await getProduct()).images ?? []) {
      files.add(image.file_id);
      await page.request.delete(`/api/admin/products/${product.id}/images/${image.id}`, { headers });
    }
    for (const id of files) expect([200, 404]).toContain((await page.request.delete(`/api/admin/uploads/${id}`, { headers })).status());
    expect((await page.request.delete(`/api/admin/products/${product.id}`, { headers })).status()).toBe(200);
  }
});
