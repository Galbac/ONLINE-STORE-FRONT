import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('image upload validates content, displays the stored file, survives lookup and deletes it', async ({ page, context }, testInfo) => {
  await context.addInitScript(() => { if (window.top === window) localStorage.setItem('pobeda_cookie_consent', 'accepted'); });
  await page.goto('/admin/login?next=%2Fadmin%2Fuploads');
  await page.locator('[name=login]:visible').fill('+79990000001');
  await page.locator('[name=password]:visible').fill('StrongPassword123');
  await page.locator('[type=submit]:visible').click();
  await page.waitForURL('**/admin/uploads');
  const token = await page.evaluate(() => localStorage.getItem('admin_access_token') || sessionStorage.getItem('admin_access_token'));
  const headers = { Authorization: `Bearer ${token}` };
  const file = page.locator('main:visible').getByLabel('Загрузить файл', { exact: true }).or(page.locator('main:visible').getByLabel('Выбрать другой файл', { exact: true }));
  await expect(file).toBeEnabled();
  const upload = page.getByRole('button', { name: 'Загрузить', exact: true });
  let uploadRequests = 0;
  page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/admin/uploads/image') uploadRequests++; });
  await file.setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') });
  await expect(page.getByText('invalid.txt', { exact: true })).toBeVisible();
  await upload.click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Можно загрузить только изображение');
  await file.setInputFiles({ name: 'empty.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(0) });
  await upload.click();
  await expect(page.locator('main').getByRole('alert')).toContainText('непустое видео MP4');
  expect(uploadRequests).toBe(0);
  await file.setInputFiles({ name: 'forged.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
  await expect(page.getByText('forged.png', { exact: true })).toBeVisible();
  const rejected = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/admin/uploads/image');
  await upload.click();
  expect((await rejected).status()).toBe(400);
  await expect(page.locator('main').getByRole('alert')).toBeVisible();
  await file.setInputFiles(path.resolve(__dirname, '../../public/icons/icon-192x192.png'));
  const accepted = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/admin/uploads/image');
  let id: number | undefined;
  try {
    await upload.click();
    const response = await accepted;
    expect(response.status()).toBe(201);
    const saved = await response.json();
    id = saved.id;
    expect(saved.mime_type).toMatch(/^image\//);
    expect(saved.size).toBeGreaterThan(0);
    const information = page.locator('main:visible #media-details');
    await expect(information.getByRole('heading')).toHaveText('Информация о файле № ' + id);
    await expect(information).toContainText('icon-192x192.png');
    const image = information.locator('img');
    await expect.poll(() => image.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const stored = await page.request.get(saved.url);
    expect(stored.status()).toBe(200);
    expect(stored.headers()['content-type']).toMatch(/^image\//);
    const kind = page.locator('main:visible').getByLabel('Тип файла', { exact: true });
    await kind.selectOption('video');
    await expect(page).toHaveURL(/kind=video/);
    await expect(page.getByRole('region', { name: 'Галерея файлов' })).not.toContainText('icon-192x192.png');
    await kind.selectOption('image');
    await expect(page).toHaveURL(/kind=image/);
    await page.reload();
    await expect(kind).toHaveValue('image');
    await page.locator('main:visible').getByPlaceholder('Имя файла').fill('icon-192x192.png');
    const storedFile = page.locator('main:visible').getByRole('button', { name: new RegExp('icon-192x192.png № ' + id + ' ') });
    await storedFile.click();
    await expect(information.getByRole('heading')).toHaveText('Информация о файле № ' + id);
    await expect(information).toContainText('icon-192x192.png');
    await expect.poll(() => image.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await page.screenshot({ path: testInfo.outputPath('stored-image.png'), fullPage: true });
    const removed = page.waitForResponse(response => response.request().method() === 'DELETE' && new URL(response.url()).pathname === `/api/admin/uploads/${id}`);
    await page.getByRole('button', { name: 'Удалить файл', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: /Удалить файл из хранилища/ });
    await dialog.getByRole('button', { name: 'Удалить', exact: true }).click();
    expect((await removed).status()).toBe(200);
    await expect(information.locator('img')).toHaveCount(0);
    expect((await page.request.get(`/api/uploads/${id}`, { headers })).status()).toBe(404);
    id = undefined;
    await expect(storedFile).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: /^Файлы/ })).toBeVisible();
    await expect(storedFile).toHaveCount(0);
  } finally {
    if (id !== undefined) await page.request.delete(`/api/admin/uploads/${id}`, { headers });
  }
});

test('content manager can upload and inspect images but cannot delete them', async ({ page, context }) => {
  await context.addInitScript(() => { if (window.top === window) localStorage.setItem('pobeda_cookie_consent', 'accepted'); });
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  const headers = { Authorization: `Bearer ${(await auth.json()).access_token}` };
  const suffix = Date.now().toString();
  const created = await page.request.post('/api/admin/staff', { headers, data: {
    name: `Upload manager ${suffix}`, phone: `+7990${suffix.slice(-7)}`, role: 'content_manager', password: 'StrongPassword123',
  } });
  expect(created.status()).toBe(201);
  const staff = await created.json();
  let id: number | undefined;
  try {
    const uploaded = await page.request.post('/api/admin/uploads/image', { headers, multipart: {
      file: { name: 'permission-fixture.png', mimeType: 'image/png', buffer: await readFile(path.resolve(__dirname, '../../public/icons/icon-192x192.png')) },
      entity_type: 'other',
    } });
    expect(uploaded.status()).toBe(201);
    id = (await uploaded.json()).id;
    await page.goto('/admin/login?next=%2Fadmin%2Fuploads');
    await page.locator('[name=login]:visible').fill(staff.phone);
    await page.locator('[name=password]:visible').fill('StrongPassword123');
    await page.locator('[type=submit]:visible').click();
    await page.waitForURL('**/admin/uploads');
    await expect(page.getByRole('button', { name: 'Загрузить файл', exact: true })).toBeEnabled();
    await page.locator('main:visible').getByPlaceholder('Имя файла').fill('permission-fixture.png');
    await page.locator('main:visible').getByRole('button', { name: new RegExp('permission-fixture.png № ' + id + ' ') }).click();
    await expect(page.locator('main:visible #media-details')).toContainText('permission-fixture.png');
    await expect(page.getByRole('button', { name: 'Удалить файл', exact: true })).toHaveCount(0);
    const token = await page.evaluate(() => localStorage.getItem('admin_access_token') || sessionStorage.getItem('admin_access_token'));
    expect((await page.request.delete(`/api/admin/uploads/${id}`, { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(403);
    expect((await page.request.get(`/api/uploads/${id}`, { headers })).status()).toBe(200);
    const products = await (await page.request.get('/api/admin/products?limit=1', { headers })).json();
    const productId = products.items[0].id;
    await page.goto('/admin/products');
    await expect(page.getByRole('link', { name: 'Создать товар', exact: true })).toHaveCount(0);
    await page.goto('/admin/products/' + productId);
    await expect(page.locator('main [name=name]')).toBeDisabled();
    await expect(page.locator('main:visible')).toContainText('Только просмотр');
    await expect(page.locator('main:visible button[data-quick-save]')).toHaveCount(0);
    await expect(page.locator('main:visible [name=slug]')).toBeDisabled();
    await expect(page.locator('main button').filter({ hasText: /^Удалить$/ })).toHaveCount(0);
    const removeImages = page.locator('main button[aria-label="Удалить"]');
    for (const button of await removeImages.all()) await expect(button).toBeDisabled();
    await expect(page.locator('main button[aria-label="Удалить"]:enabled')).toHaveCount(0);
    await expect(page.locator('main').getByRole('button', { name: 'Сохранить цены и остатки', exact: true })).toHaveCount(0);
    await expect(page.locator('main:visible input[type=number]:enabled')).toHaveCount(0);
    await page.goto('/admin/products/create');
    await expect(page.getByRole('heading', { name: 'Недостаточно прав', exact: true })).toBeVisible();
  } finally {
    if (id !== undefined) expect((await page.request.delete(`/api/admin/uploads/${id}`, { headers })).status()).toBe(200);
    expect((await page.request.delete(`/api/admin/staff/${staff.id}`, { headers })).status()).toBe(200);
  }
});

test('a newly linked campaign photo requires a fresh, explicit confirmation', async ({ page, context }) => {
  const confirmations: Array<string | null> = [];
  let inCampaign = false;
  let removed = false;
  let holdSearch = false;
  let resume!: () => void;
  const gate = new Promise<void>(resolve => { resume = resolve; });
  await page.route(url => url.pathname === '/api/admin/uploads', async route => {
    if (holdSearch) await gate;
    const items = removed ? [] : [{
      id: 533, url: '/favicon-64x64.png', original_filename: 'announcement.png', size: 1105,
      created_at: '2026-12-30T09:00:00Z', storage_type: 'local', mime_type: 'image/png',
      entity_type: 'banner', used_by: [], in_campaign: inCampaign,
    }];
    await route.fulfill({ json: { items, page: 1, limit: 30, pages: 1, total: items.length } });
  });
  await page.route(url => url.pathname === '/api/admin/uploads/533', async route => {
    expect(route.request().method()).toBe('DELETE');
    const confirm = new URL(route.request().url()).searchParams.get('confirm_campaign_image');
    confirmations.push(confirm);
    if (confirm !== 'true') {
      inCampaign = true;
      return route.fulfill({ status: 409, json: { detail: 'Фото уже используется в рассылке.' } });
    }
    removed = true;
    return route.fulfill({ json: { message: 'Файл удалён.' } });
  });
  await context.addInitScript(() => { if (window.top === window) localStorage.setItem('pobeda_cookie_consent', 'accepted'); });
  await page.goto('/admin/login?next=%2Fadmin%2Fuploads');
  await page.locator('[name=login]:visible').fill('+79990000001');
  await page.locator('[name=password]:visible').fill('StrongPassword123');
  await page.locator('[type=submit]:visible').click();
  await page.waitForURL('**/admin/uploads');

  await page.locator('main:visible').getByPlaceholder('Имя файла').fill('announcement');
  const photo = page.getByRole('button', { name: /announcement\.png/ });
  await expect(photo).toBeVisible();
  const details = page.locator('#media-details');
  const remove = details.getByRole('button', { name: 'Удалить файл', exact: true });
  holdSearch = true;
  try {
    await page.locator('main:visible').getByPlaceholder('Имя файла').fill('announcement.png');
    await expect(page.getByRole('region', { name: 'Галерея файлов' })).toHaveAttribute('aria-busy', 'true');
    await expect(photo).toBeEnabled();
    await photo.click();
    await expect(details).toBeVisible();
    await expect(remove).toBeDisabled();
  } finally {
    holdSearch = false;
    resume();
  }
  await remove.click();
  const first = page.getByRole('dialog', { name: /Удалить файл из хранилища/ });
  await first.getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(details).toContainText('Рассылка покупателям');
  await remove.click();
  const warning = page.getByRole('dialog', { name: /Удалить фото из рассылки/ });
  await expect(warning).toContainText('Текст останется');
  await expect(warning.getByRole('img', { name: 'Выбранное фото' })).toBeVisible();
  await warning.getByRole('button', { name: 'Отмена' }).click();
  await expect(warning).toHaveCount(0);
  expect(confirmations).toEqual([null]);
  await remove.click();
  await warning.getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(photo).toHaveCount(0);
  expect(confirmations).toEqual([null, 'true']);
});
