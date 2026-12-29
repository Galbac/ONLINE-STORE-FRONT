import { openOrderPane } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';
import type { Locator } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

async function expectUnobscuredFeedback(feedback: Locator) {
  await expect(feedback).toBeInViewport({ ratio: 1 });
  await expect(feedback).toBeFocused();
  await expect.poll(() => feedback.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    const x = bounds.left + bounds.width / 2;
    return [bounds.top + 2, bounds.top + bounds.height / 2, bounds.bottom - 2]
      .every(y => element.contains(document.elementFromPoint(x, y)));
  })).toBe(true);
}

test('payment creation errors remain visible and focused after submitting the order payment controls', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  const headers = { Authorization: `Bearer ${token}` };
  const list = await page.request.get('/api/profile/orders?limit=1', { headers });
  expect(list.status()).toBe(200);
  const id = (await list.json()).items[0]?.id as number;
  expect(id).toBeGreaterThan(0);
  const detail = await page.request.get(`/api/orders/${id}`, { headers });
  const status = await page.request.get(`/api/orders/${id}/status`, { headers });
  expect(detail.status()).toBe(200);
  expect(status.status()).toBe(200);
  const order = await detail.json();
  const currentStatus = await status.json();
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
  }, token);
  await page.route(`**/api/orders/${id}`, route => route.fulfill({ json: {
    ...order, status: 'pending_payment', payment_status: 'unpaid', payment_method: 'online', payment: null,
  } }));
  await page.route(`**/api/orders/${id}/status`, route => route.fulfill({ json: {
    ...currentStatus, status: 'pending_payment', payment_status: 'unpaid',
  } }));
  await page.route('**/api/payments/create', route => route.fulfill({ status: 503, json: { detail: 'Не удалось создать платёж у провайдера' } }));
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`/profile/orders/${id}`);
    await page.getByRole('button', { name: 'Оплатить заказ', exact: true }).click();
    const error = page.getByRole('alert').filter({ hasText: 'Не удалось создать платёж у провайдера' });
    await expectUnobscuredFeedback(error);
    await expect(page.getByRole('button', { name: 'Оплатить заказ', exact: true })).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath(`payment-feedback-${width}.png`) });
    await page.waitForLoadState('networkidle');
  }
  expect(consoleErrors.errors).toEqual([]);
});

test('admin order action errors are announced in the viewport and preserve the rejected form', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  const login = await page.request.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  const list = await page.request.get('/api/admin/orders?status=new&limit=1', { headers: { Authorization: `Bearer ${token}` } });
  expect(list.status()).toBe(200);
  const order = (await list.json()).items[0];
  expect(order?.status).toBe('new');
  const id = order.id as number;
  expect(id).toBeGreaterThan(0);
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
  await page.route(`**/api/admin/orders/${id}`, route => route.request().method() === 'PATCH'
    ? route.fulfill({ status: 400, json: { detail: 'Контрольная ошибка сохранения комментария' } }) : route.continue());
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`/admin/orders/${id}`);
    await openOrderPane(page, 'Клиент');
    const form = page.locator('main form').filter({ has: page.locator('[name=internal_comment]') });
    await form.locator('[name=internal_comment]').fill('Сохраняемый черновик');
    await form.getByRole('button', { name: 'Сохранить', exact: true }).click();
    const error = page.getByRole('alert').filter({ hasText: 'Контрольная ошибка сохранения комментария' });
    await expectUnobscuredFeedback(error);
    await expect(form.locator('[name=internal_comment]')).toHaveValue('Сохраняемый черновик');
    await expect(form.getByRole('button', { name: 'Сохранить', exact: true })).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath(`admin-action-feedback-${width}.png`) });
    await page.waitForLoadState('networkidle');
  }
  expect(consoleErrors.errors).toEqual([]);
});
