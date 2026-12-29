import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('open home, search, catalog and product pages follow both changes of the main image', async ({ customer, regularPriceCategoryId, consoleErrors }) => {
  test.setTimeout(65000);
  const { page, storeId } = customer;
  const admin = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(admin.status()).toBe(200);
  const headers = { Authorization: 'Bearer ' + (await admin.json()).access_token };
  const suffix = Date.now();
  const name = '000 Gallery ' + suffix;
  const slug = 'live-photos-' + suffix;
  const created = await page.request.post('/api/admin/products', { headers, data: {
    name, slug, category_id: regularPriceCategoryId, price: '100', unit: 'шт', product_type: 'piece',
    min_quantity: 1, quantity_step: 1, stock_quantity: 5, low_stock_threshold: 0,
  } });
  expect(created.status()).toBe(201);
  const route = '/api/admin/products/' + (await created.json()).id;
  try {
    const listed = await page.request.patch(route + '/stores/' + storeId, { headers, data: { stock_quantity: 5, price: '100' } });
    expect(listed.status()).toBe(200);
    for (const [index, filename] of ['icon-192x192.png', 'icon-512x512.png'].entries()) {
      const uploaded = await page.request.post(route + '/images', { headers, multipart: {
        file: { name: filename, mimeType: 'image/png', buffer: await readFile(path.resolve(__dirname, '../../public/icons', filename)) },
        is_main: index === 0, sort_order: index + 1,
      } });
      expect(uploaded.status()).toBe(201);
    }
    const images: { id: number; url: string }[] = (await (await page.request.get(route, { headers })).json()).images;
    expect(images).toHaveLength(2);
    expect(images[0]!.url).not.toEqual(images[1]!.url);
    for (const url of ['/', '/search?q=' + encodeURIComponent(name), '/catalog?sort=name_asc', '/product/' + slug]) {
      await page.goto(url);
      await expect(page.locator('html')).toHaveAttribute('data-live', '1');
      const photo = page.locator('main').getByRole('img', { name, exact: true }).first();
      await photo.scrollIntoViewIfNeeded();
      const current = () => photo.evaluate((image: HTMLImageElement) =>
        image.complete && image.naturalWidth ? decodeURIComponent(image.currentSrc) : '');
      await expect.poll(current, { message: 'initial photo on ' + url }).toContain(images[0]!.url);
      for (const order of [[images[1]!, images[0]!], [images[0]!, images[1]!]] as const) {
        const sorted = await page.request.patch(route + '/images/sort', { headers, data: {
          images: order.map((item, index) => ({ image_id: item.id, sort_order: index + 1, is_main: index === 0 })),
        } });
        expect(sorted.status()).toBe(200);
        await expect.configure({ soft: true }).poll(current, { message: 'live photo on ' + url, timeout: 5500 }).toContain(order[0].url);
      }
    }
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    const remaining = await (await page.request.get(route, { headers })).json();
    for (const image of remaining.images) {
      await page.request.delete(route + '/images/' + image.id, { headers });
      const removed = await page.request.delete('/api/admin/uploads/' + image.file_id, { headers });
      expect([200, 404]).toContain(removed.status());
    }
    expect((await page.request.delete(route, { headers })).status()).toBe(200);
  }
});
