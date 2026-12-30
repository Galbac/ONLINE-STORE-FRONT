import type { BrowserContext, Page } from '@playwright/test';
import { findOrderFixture } from '../helpers/order-fixture';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

async function prepare(page: Page, context: BrowserContext, baseURL: string) {
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  const headers = { Authorization: `Bearer ${token}` };
  const selectedOrder = await findOrderFixture(page.request, headers, 'online');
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
      payment: { ...payment, provider: 'yookassa', status: paymentStatus, can_cancel: true },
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
    const voidPayment = page.getByRole('button', { name: 'Отменить платёж', exact: true });
    let attempts = 0;
    await page.route(`**/api/payments/${payment.id}/cancel`, route => {
      attempts++;
      return route.fulfill({ status: 503, json: { detail: 'Отмена не подтверждена' } });
    });
    await voidPayment.click();
    const dialog = page.getByRole('dialog', { name: /Отменить платёж на/ });
    await expect(dialog).toContainText(order.order_number);
    await dialog.getByRole('button', { name: 'Оставить' }).click();
    expect(attempts).toBe(0);
    await voidPayment.click();
    await dialog.getByRole('button', { name: 'Отменить платёж' }).click();
    await expect(page.getByText(/Отмена не подтверждена/).first()).toBeVisible();
    expect(attempts).toBe(1);
    await expect(voidPayment).toBeVisible();
    await expect(page.getByRole('button', { name: 'Отменить заказ', exact: true })).toHaveCount(0);
    expect(consoleErrors.errors).toEqual([]);
  });
}


for (const [result, label] of [['cancelled', 'Отменён'], ['failed', 'Ошибка оплаты']] as const) {
  test(`${result}: distinguish the last payment attempt from the unpaid order`, async ({ page, context, baseURL, consoleErrors }) => {
    const { order, payment, token } = await prepare(page, context, baseURL!);
    const statusResponse = await page.request.get(`/api/orders/${order.id}/status`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const status = await statusResponse.json();
    const attempt = { ...payment, provider: 'tbank', status: result, can_cancel: false, payment_url: null };
    await page.route(`**/api/orders/${order.id}`, route => route.fulfill({ json: {
      ...order, status: 'pending_payment', payment_method: 'online', payment_status: 'unpaid', payment: attempt,
    } }));
    await page.route(`**/api/orders/${order.id}/status`, route => route.fulfill({ json: {
      ...status, status: 'pending_payment', payment_status: 'unpaid',
    } }));
    await page.route(`**/api/payments/${payment.id}`, route => route.fulfill({ json: {
      ...attempt, order_id: order.id, currency: 'RUB', created_at: order.created_at, updated_at: order.updated_at,
    } }));
    await page.goto(`/profile/orders/${order.id}`);
    const aside = page.locator('aside').filter({ hasText: 'Статус платежа' });
    await expect(aside.getByText('Ожидает оплаты', { exact: true })).toHaveCount(1);
    await expect(aside.getByText(label, { exact: true })).toBeVisible();
    await expect(aside.getByRole('button', { name: 'Оплатить заказ' })).toBeVisible();
    await expect(aside.getByRole('button', { name: 'Отменить платёж' })).toHaveCount(0);
    expect(consoleErrors.errors).toEqual([]);
  });
}

test('staff cancels during buyer confirmation: refresh the attempt without another POST', async ({ page, context, baseURL, consoleErrors }) => {
  const { order, payment, token } = await prepare(page, context, baseURL!);
  const response = await page.request.get(`/api/orders/${order.id}/status`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const status = await response.json();
  let cancelled = false;
  let requests = 0;
  const attempt = () => ({
    ...payment, order_id: order.id, provider: 'tbank', currency: 'RUB',
    status: cancelled ? 'cancelled' : 'waiting_for_capture', can_cancel: !cancelled,
    created_at: order.created_at, updated_at: order.updated_at, payment_url: null,
  });
  const state = () => ({
    status: cancelled ? 'pending_payment' : 'new',
    payment_status: cancelled ? 'unpaid' : 'waiting_for_capture',
  });
  await page.route(`**/api/orders/${order.id}`, route => route.fulfill({ json: {
    ...order, ...state(), payment_method: 'online', payment: attempt(),
  } }));
  await page.route(`**/api/orders/${order.id}/status`, route => route.fulfill({ json: { ...status, ...state() } }));
  await page.route(`**/api/payments/${payment.id}`, route => route.fulfill({ json: attempt() }));
  await page.route(`**/api/payments/${payment.id}/cancel`, route => {
    requests++;
    return route.fulfill({ status: 400, json: { detail: 'Уже отменён' } });
  });
  await page.goto(`/profile/orders/${order.id}`);
  await page.getByRole('button', { name: 'Отменить платёж', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: /Отменить платёж на/ });
  await expect(dialog).toBeVisible();
  cancelled = true;
  await dialog.getByRole('button', { name: 'Отменить платёж' }).click();
  await expect(page.getByText(/Платёж уже отменён/)).toBeVisible();
  expect(requests).toBe(0);
  await expect(page.getByText(/Не удалось загрузить сведения об оплате/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Оплатить заказ' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Отменить платёж' })).toHaveCount(0);
  expect(consoleErrors.errors).toEqual([]);
});
