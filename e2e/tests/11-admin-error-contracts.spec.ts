import { test, expect } from '../helpers/test-base';
import type { Page } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

async function login(page: Page) {
  await page.goto('/admin/login');
  await page.locator('[name=login]:visible').fill('+79990000001');
  await page.locator('[name=password]:visible').fill('StrongPassword123');
  await page.locator('[type=submit]:visible').click();
  await page.waitForURL('**/admin/dashboard');
  const consent = page.getByRole('button', { name: 'Понятно', exact: true });
  if (await consent.isVisible()) await consent.click();
}

for (const { path, endpoint, empty, action } of [
  { path: '/admin/orders/assembly', endpoint: '/api/admin/orders/assembly', empty: 'Все заказы собраны!', action: /Начать сборку|Собрано/ },
  { path: '/admin/orders/courier', endpoint: '/api/admin/orders/courier/queue', empty: 'Все заказы доставлены!', action: /Забрать заказ|Вручено покупателю/ },
]) {
  test(`${path} distinguishes queue failure from completion and reports rejected actions`, async ({ page, consoleErrors }) => {
    await login(page);
    await page.route(`**${endpoint}`, route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Очередь временно недоступна' }) }));
    await page.goto(path);
    await expect(page.locator('main').getByRole('alert')).toContainText('Очередь временно недоступна');
    await expect(page.getByText(empty, { exact: true })).toHaveCount(0);
    await page.unroute(`**${endpoint}`);
    const reloaded = page.waitForResponse(response => new URL(response.url()).pathname === endpoint);
    await page.getByRole('button', { name: 'Повторить загрузку', exact: true }).click();
    const response = await reloaded;
    expect(response.status()).toBe(200);
    const data = await response.json();
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
    expect(data.items.length).toBeGreaterThan(0);
    const first = data.items[0];
    await expect(page.getByText(`№${first.order_number}`, { exact: true })).toBeVisible();
    await page.route('**/api/admin/orders/*/*', route => route.request().method() === 'POST'
      ? route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: 'Статус уже изменён другим сотрудником' }) })
      : route.continue());
    await page.getByRole('button', { name: action }).first().click();
    await expect(page.locator('main').getByRole('alert')).toContainText('Статус уже изменён другим сотрудником');
    await expect(page.getByText(`№${first.order_number}`, { exact: true })).toBeVisible();
    expect(consoleErrors.errors).toEqual([]);
  });
}

for (const { path, endpoint, empty } of [
  { path: '/admin/reviews', endpoint: '/api/admin/reviews', empty: 'Отзывы не найдены' },
  { path: '/admin/feedback', endpoint: '/api/admin/feedback', empty: 'Обращений пока нет' },
  { path: '/admin/banners', endpoint: '/api/admin/banners', empty: 'Баннеров пока нет' },
]) {
  test(`${path} retries failed loading without an invented empty state`, async ({ page, consoleErrors }) => {
    await login(page);
    await page.route(`**${endpoint}`, route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Данные временно недоступны' }) }));
    await page.goto(path);
    await expect(page.locator('main').getByRole('alert')).toContainText('Данные временно недоступны');
    await expect(page.getByText(empty, { exact: true })).toHaveCount(0);
    await page.unroute(`**${endpoint}`);
    const response = page.waitForResponse(response => new URL(response.url()).pathname === endpoint);
    await page.getByRole('button', { name: 'Повторить загрузку', exact: true }).click();
    expect((await response).status()).toBe(200);
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
    expect(consoleErrors.errors).toEqual([]);
  });
}

test('1C refresh failure never reports a successful refresh or invented zero jobs', async ({ page, consoleErrors }) => {
  await login(page);
  await page.goto('/admin/integration/1c');
  for (const endpoint of ['/api/admin/integration/1c/status', '/api/health/1c']) {
    await page.route(`**${endpoint}`, route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Состояние 1С временно недоступно' }) }));
  }
  await page.getByRole('button', { name: 'Обновить', exact: true }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Состояние 1С временно недоступно');
  await expect(page.getByText('Статус 1С обновлён.', { exact: true })).toHaveCount(0);
  await expect(page.locator('article').filter({ has: page.getByText('Активные задачи', { exact: true }) })).toContainText('Нет данных');
  expect(consoleErrors.errors).toEqual([]);
});

test('legal document loading failure blocks save and offers retry for the selected document', async ({ page, consoleErrors }) => {
  await login(page);
  const token = await page.evaluate(() => localStorage.getItem('admin_access_token') || sessionStorage.getItem('admin_access_token'));
  const docs = await (await page.request.get('/api/admin/legal-documents', { headers: { Authorization: `Bearer ${token}` } })).json();
  expect(docs.length).toBeGreaterThan(1);
  const target = docs[1];
  await page.goto('/admin/legal-documents');
  await page.route(`**/api/admin/legal-documents/${target.slug}`, route => route.request().method() === 'GET'
    ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Документ временно недоступен' }) })
    : route.continue());
  await page.locator('main nav').getByRole('button').filter({ hasText: target.title }).first().click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Документ временно недоступен');
  await expect(page.getByRole('button', { name: 'Сохранить документ', exact: true }).first()).toBeDisabled();
  await page.unroute(`**/api/admin/legal-documents/${target.slug}`);
  const loaded = page.waitForResponse(response => new URL(response.url()).pathname === `/api/admin/legal-documents/${target.slug}`);
  await page.getByRole('button', { name: 'Повторить загрузку', exact: true }).click();
  expect((await loaded).status()).toBe(200);
  await expect(page.getByPlaceholder('Публичная оферта')).toHaveValue(target.title);
  await expect(page.getByRole('button', { name: 'Сохранить документ', exact: true }).first()).toBeEnabled();
  expect(consoleErrors.errors).toEqual([]);
});

test('1C imports display partial failures and retain the result when status reload fails', async ({ page, consoleErrors }, testInfo) => {
  await login(page);
  const api = '/api/admin/integration/1c';
  const product = 'product-' + 'x'.repeat(90);
  let failRefresh = false;
  await page.route('**/api/health/1c', route => route.fulfill({ json: { enabled: true, available: true, status: 'ok' } }));
  await page.route('**' + api + '/status', route => route.fulfill(failRefresh
    ? { status: 503, json: { detail: 'Не удалось получить состояние обмена' } }
    : { json: { status: 'ok', enabled: true, available: true, api_url_configured: true, active_jobs_count: 0 } }));
  const responses = [
    { job_id: 501, status: 'partial', updated: 3, errors: [{ product_external_1c_id: product, message: 'Товар не найден' }] },
    { job_id: 502, status: 'error', updated: 0, errors: [{ message: 'Неизвестный магазин' }] },
    { job_id: 503, status: 'success', updated: 4, errors: [] },
  ];
  let requests = 0;
  await page.route('**' + api + '/sync/prices', route => {
    expect(route.request().method()).toBe('POST');
    return route.fulfill({ json: responses[requests++] });
  });
  await page.goto('/admin/integration/1c');
  const main = page.locator('main');
  const refresh = main.getByRole('button', { name: 'Обновить', exact: true });
  const sync = main.getByRole('button', { name: 'Синхронизировать цены' });
  await refresh.click();
  await expect(main.getByText('Статус 1С обновлён.', { exact: true })).toBeVisible();
  await sync.click();
  const issue = main.getByRole('alert', { name: 'Результат обмена' });
  await expect(issue).toContainText('Выполнено частично');
  await expect(issue).toContainText(product + ' — Товар не найден');
  await expect(issue.locator('dd')).toHaveText(['501', '3', '1']);
  await expect(issue.getByRole('link', { name: 'Журнал обмена' })).toHaveAttribute('href', '/admin/integration/1c/logs');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('partial.png'), fullPage: true });
  await sync.click();
  await expect(issue).toContainText('Ошибка обмена');
  await expect(issue).toContainText('Неизвестный магазин');
  await expect(issue.locator('dd')).toHaveText(['502', '0', '1']);
  await expect(sync).toBeEnabled();
  failRefresh = true;
  await sync.click();
  const result = main.getByRole('status', { name: 'Результат обмена' });
  await expect(result).toContainText('Успешно');
  await expect(result.locator('dd')).toHaveText(['503', '4', '0']);
  await expect(main.getByRole('alert')).toContainText('Не удалось получить состояние обмена');
  await expect(sync).toBeDisabled();
  failRefresh = false;
  await refresh.click();
  await expect(sync).toBeEnabled();
  await expect(main.getByRole('alert')).toHaveCount(0);
  expect(requests).toBe(3);
  expect(consoleErrors.errors).toEqual([]);
});
