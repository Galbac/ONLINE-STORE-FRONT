import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

async function prepare(page: Page, context: BrowserContext, baseURL: string) {
  const login = await page.request.post('/api/auth/login', {
    data: { login: '+79990000003', password: 'StrongPassword123' },
  });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  const headers = { Authorization: `Bearer ${token}` };
  const orders = await page.request.get('/api/profile/orders?limit=100', { headers });
  expect(orders.status()).toBe(200);
  let id: number | undefined;
  for (const candidate of (await orders.json()).items) {
    const detail = await page.request.get(`/api/orders/${candidate.id}`, { headers });
    expect(detail.status()).toBe(200);
    if (!(await detail.json()).payment) {
      id = candidate.id as number;
      break;
    }
  }
  expect(id, 'Tracking fixture must not depend on an external payment provider').toBeDefined();
  const response = await page.request.get(`/api/orders/${id}/tracking`, { headers });
  expect(response.status()).toBe(200);
  const tracking = await response.json();
  const stores = await page.request.get('/api/delivery/pickup-points?only_active=true&limit=1');
  expect(stores.status()).toBe(200);
  const store = (await stores.json()).items[0];
  tracking.current_status = 'assembling';
  tracking.steps = ['created', 'confirmed', 'assembling'].map((key, index) => ({
    step_key: key, title: ['Заказ оформлен', 'Подтвержден', 'Сборка заказа'][index],
    description: 'Контрольное состояние ответа трекинга', timestamp: null,
    is_completed: true, is_current: index === 2,
  }));
  await context.addCookies([
    { name: 'access_token', value: token, url: new URL(baseURL).origin },
    { name: 'current_store_id', value: String(store.id), url: new URL(baseURL).origin },
  ]);
  await context.addInitScript(({ token, store }) => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
    localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
  }, { token, store });
  return { id, tracking };
}

test('tracking first-load failure shows an accessible retry and recovers keyboard focus', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  const { id, tracking } = await prepare(page, context, baseURL!);
  let failed = true;
  await page.route(`**/api/orders/${id}/tracking`, route => route.fulfill(failed
    ? { status: 503, json: { detail: 'Controlled tracking outage' } }
    : { json: tracking }));
  await page.goto(`/profile/orders/${id}`);
  const error = page.getByRole('alert').filter({ hasText: 'Не удалось загрузить статус заказа' });
  await expect(error).toBeVisible();
  await expect(page.getByRole('status', { name: 'Загрузка статуса заказа' })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('tracking-first-error.png'), fullPage: true });
  failed = false;
  const retry = error.getByRole('button', { name: 'Повторить загрузку статуса', exact: true });
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(error).toHaveCount(0);
  const heading = page.getByRole('heading', { name: `Трекинг заказа ${tracking.order_number}`, exact: true });
  await expect(heading).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('tracking-recovered.png'), fullPage: true });
  expect(consoleErrors.errors).toEqual([]);
});

test('tracking retains its last data after a polling failure and pauses while hidden', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  const { id, tracking } = await prepare(page, context, baseURL!);
  let failed = false;
  let requests = 0;
  await page.route(`**/api/orders/${id}/tracking`, route => {
    requests += 1;
    return route.fulfill(failed ? { status: 503, json: { detail: 'Controlled polling outage' } } : { json: tracking });
  });
  await page.clock.install();
  await page.goto(`/profile/orders/${id}`);
  const heading = page.getByRole('heading', { name: `Трекинг заказа ${tracking.order_number}`, exact: true });
  await expect(heading).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const beforeHidden = requests;
  await page.clock.fastForward(36_000);
  await page.waitForTimeout(100);
  expect(requests).toBe(beforeHidden);
  failed = true;
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const error = page.getByRole('alert').filter({ hasText: 'Не удалось загрузить статус заказа' });
  await expect(error).toBeVisible();
  await expect(heading).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('tracking-stale-error.png'), fullPage: true });
  failed = false;
  await error.getByRole('button', { name: 'Повторить загрузку статуса', exact: true }).click();
  await expect(error).toHaveCount(0);
  await expect(heading).toBeVisible();
  expect(consoleErrors.errors).toEqual([]);
});

test('tracking does not overlap refreshes when visibility resumes during a pending response', async ({ page, context, baseURL, consoleErrors }) => {
  const { id, tracking } = await prepare(page, context, baseURL!);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let requests = 0;
  await page.route(`**/api/orders/${id}/tracking`, async route => {
    requests += 1;
    await gate;
    await route.fulfill({ json: tracking });
  });
  await page.goto(`/profile/orders/${id}`);
  await expect.poll(() => requests).toBe(1);
  try {
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      document.dispatchEvent(new Event('visibilitychange'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(100);
    expect(requests).toBe(1);
  } finally {
    release();
  }
  await expect(page.getByRole('heading', { name: `Трекинг заказа ${tracking.order_number}`, exact: true })).toBeVisible();
  expect(consoleErrors.errors).toEqual([]);
});
