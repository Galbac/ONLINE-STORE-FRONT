import type { BrowserContext, Page } from '@playwright/test';
import type { OrderDetailResponse } from '../../src/entities/order';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

async function prepare(page: Page, context: BrowserContext, baseURL: string) {
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  const headers = { Authorization: `Bearer ${token}` };
  const orders = await page.request.get('/api/profile/orders?limit=100', { headers });
  expect(orders.status()).toBe(200);
  let selectedOrder: OrderDetailResponse | null = null;
  for (const candidate of (await orders.json()).items) {
    const response = await page.request.get(`/api/orders/${candidate.id}`, { headers });
    expect(response.status()).toBe(200);
    const value = await response.json() as OrderDetailResponse;
    if (value.payment) { selectedOrder = value; break; }
  }
  if (!selectedOrder?.payment) throw new Error('A local order with payment metadata is required');
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL).origin }]);
  await context.addInitScript(token => {
    if (location.pathname.startsWith('/profile/orders/')) localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
  }, token);
  return { order: selectedOrder, payment: selectedOrder.payment, token };
}

for (const width of [390, 768, 1440]) {
  test(`payment detail outage at ${width}px retains order data and supports retry without starting payments`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
    const { order, payment } = await prepare(page, context, baseURL!);
    let failed = true;
    let requests = 0;
    const mutations: string[] = [];
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith('/api/') && ['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method())) {
        mutations.push(`${request.method()} ${new URL(request.url()).pathname}`);
      }
    });
    await page.route(`**/api/payments/${payment.id}`, route => {
      requests += 1;
      return route.fulfill(failed
        ? { status: 503, json: { detail: 'Не удалось проверить платёж у провайдера' } }
        : { json: {
          id: payment.id, order_id: order.id, order_number: order.order_number,
          amount: payment.amount, currency: 'RUB', status: payment.status,
          provider: 'yookassa', payment_url: null, created_at: order.created_at, updated_at: order.updated_at,
        } });
    });
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`/profile/orders/${order.id}`);
    await expect(page.getByRole('heading', { name: `Заказ N°${order.order_number}`, exact: true })).toBeVisible();
    const warning = page.getByRole('alert').filter({ hasText: 'Не удалось загрузить сведения об оплате' });
    await expect(warning).toBeVisible();
    await expect(page.getByRole('button', { name: 'Оплатить заказ', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Перейти к оплате', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Отменить заказ', exact: true })).toHaveCount(0);
    const retry = warning.getByRole('button', { name: 'Повторить загрузку оплаты', exact: true });
    const beforeRetry = requests;
    const failedRetry = page.waitForResponse(response => new URL(response.url()).pathname === `/api/payments/${payment.id}` && response.status() === 503);
    await retry.click();
    await failedRetry;
    await expect(retry).toBeEnabled();
    expect(requests).toBe(beforeRetry + 1);
    await expect(warning).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`payment-outage-${width}.png`), fullPage: true });
    failed = false;
    await retry.click();
    await expect(warning).toHaveCount(0);
    await expect(page.getByRole('heading', { name: `Заказ N°${order.order_number}`, exact: true })).toBeVisible();
    await expect(page.locator('aside').getByText(`PAY-${payment.id}`, { exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: testInfo.outputPath(`payment-recovered-${width}.png`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(mutations).toEqual([]);
    expect(consoleErrors.errors).toEqual([]);
  });
}

for (const phase of ['initial', 'retry']) {
  test(`payment authentication failure during ${phase} load still clears the session`, async ({ page, context, baseURL, consoleErrors }) => {
    const { order, payment } = await prepare(page, context, baseURL!);
    let expired = phase === 'initial';
    await page.route(`**/api/payments/${payment.id}`, route => route.fulfill({
      status: expired ? 401 : 503, json: { detail: expired ? 'Сессия истекла' : 'Провайдер недоступен' },
    }));
    await page.goto(`/profile/orders/${order.id}`);
    if (phase === 'retry') {
      const retry = page.getByRole('button', { name: 'Повторить загрузку оплаты', exact: true });
      await expect(retry).toBeVisible();
      expired = true;
      await retry.click();
    }
    await expect(page).toHaveURL(/\/login\?/);
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => localStorage.getItem('access_token'))).toBeNull();
    expect((await context.cookies()).some(cookie => cookie.name === 'access_token')).toBe(false);
    await expect(page.getByRole('heading', { name: `Заказ N°${order.order_number}`, exact: true })).toHaveCount(0);
    expect(consoleErrors.errors).toEqual([]);
  });
}

for (const paymentStatus of ['pending', 'authorized', 'waiting_for_capture']) {
  test(`${paymentStatus}: active payment must be voided before canceling the order`, async ({ page, context, baseURL, consoleErrors }) => {
    const { order, payment, token } = await prepare(page, context, baseURL!);
    const statusResponse = await page.request.get(`/api/orders/${order.id}/status`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(statusResponse.status()).toBe(200);
    const status = await statusResponse.json();
    await page.route(`**/api/orders/${order.id}`, route => route.fulfill({ json: {
      ...order, status: 'pending_payment', payment_method: 'online', payment_status: 'authorized',
      payment: { ...payment, status: paymentStatus },
    } }));
    await page.route(`**/api/orders/${order.id}/status`, route => route.fulfill({ json: {
      ...status, status: 'pending_payment', payment_status: 'authorized',
    } }));
    await page.route(`**/api/payments/${payment.id}`, route => route.fulfill({ json: {
      id: payment.id, order_id: order.id, order_number: order.order_number,
      amount: payment.amount, currency: 'RUB', status: paymentStatus, provider: 'yookassa',
      payment_url: 'http://127.0.0.1:19109/pay/controlled-authorization',
      created_at: order.created_at, updated_at: order.updated_at,
    } }));
    await page.goto(`/profile/orders/${order.id}`);
    await expect(page.getByRole('heading', { name: `Заказ N°${order.order_number}`, exact: true })).toBeVisible();
    if (paymentStatus !== 'pending') {
      await expect(page.getByRole('link', { name: 'Перейти к оплате', exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Оплатить заказ', exact: true })).toHaveCount(0);
    }
    await expect(page.getByRole('button', { name: 'Отменить заказ', exact: true })).toHaveCount(0);
    await expect(page.locator('aside').getByText(paymentStatus === 'pending' ? 'Ожидает оплаты' : 'Средства зарезервированы', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Отменить платеж', exact: true })).toBeVisible();
    expect(consoleErrors.errors).toEqual([]);
  });
}
