import type { BrowserContext, Page } from '@playwright/test';
import { findOrderFixture } from '../helpers/order-fixture';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

async function prepare(page: Page, context: BrowserContext, baseURL: string) {
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  const headers = { Authorization: `Bearer ${token}` };
  const order = await findOrderFixture(page.request, headers, 'on_delivery', 'paid');
  const status = await page.request.get(`/api/orders/${order.id}/status`, { headers });
  expect(status.status()).toBe(200);
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL).origin }]);
  await context.addInitScript(token => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
  }, token);
  return { order, status: await status.json() };
}

test('receipt backdrop covers the mobile navigation and restores keyboard focus', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  const { order } = await prepare(page, context, baseURL!);
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`/profile/orders/${order.id}`);
    const trigger = page.getByRole('button', { name: 'Чек 54-ФЗ', exact: true });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'Фискальный чек недоступен', exact: true });
    await expect(dialog).toBeVisible();
    const overlay = await dialog.evaluate(element => {
      const top = document.elementFromPoint(innerWidth / 2, innerHeight - 10);
      return { coversNavigation: element.parentElement?.contains(top), topElement: top?.outerHTML.slice(0, 400) };
    });
    await testInfo.attach(`receipt-overlay-${width}`, { body: JSON.stringify(overlay), contentType: 'application/json' });
    expect(overlay.coversNavigation).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`receipt-overlay-${width}.png`), fullPage: true });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
  expect(consoleErrors.errors).toEqual([]);
});

test('order totals and payment methods do not claim an unpaid or refunded order was paid', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  const { order, status } = await prepare(page, context, baseURL!);
  const cases = [
    { method: null, paymentStatus: 'unpaid', label: '—' },
    { method: 'sbp', paymentStatus: 'unpaid', label: 'СБП (в 1 клик)' },
    { method: 'on_delivery', paymentStatus: 'unpaid', label: 'При получении' },
    { method: 'online', paymentStatus: 'paid', label: 'Онлайн картой' },
    { method: 'online', paymentStatus: 'refunded', label: 'Онлайн картой' },
    { method: 'sbp', paymentStatus: 'partial_refunded', label: 'СБП (в 1 клик)' },
  ];
  let current = cases[0]!;
  await page.route(`**/api/orders/${order.id}`, route => route.fulfill({ json: {
    ...order, status: 'cancelled', payment_status: current.paymentStatus, payment_method: current.method, payment: null,
  } }));
  await page.route(`**/api/orders/${order.id}/status`, route => route.fulfill({ json: {
    ...status, status: 'cancelled', payment_status: current.paymentStatus,
  } }));
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const scenario of cases) {
      current = scenario;
      await page.goto(`/profile/orders/${order.id}`);
      const payment = page.locator('aside section').filter({ has: page.getByRole('heading', { name: 'Оплата', exact: true }) });
      await expect(payment).toBeVisible();
      await expect(payment.getByText(scenario.label, { exact: true }).first()).toBeVisible();
      const unpaid = scenario.paymentStatus === 'unpaid';
      await expect(payment.getByText('Ожидает оплаты', { exact: true })).toHaveCount(0);
      await expect(payment.getByText('Оплата не требуется', { exact: true })).toHaveCount(unpaid ? 1 : 0);
      await expect(page.getByRole('button', { name: 'Чек 54-ФЗ' })).toHaveCount(unpaid ? 0 : 1);
      await expect(page.getByRole('button', { name: 'Оплатить заказ' })).toHaveCount(0);
      await expect(payment.getByText('Итого оплачено', { exact: true })).toHaveCount(0);
      await expect(payment.getByText('Итого по заказу', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await page.waitForLoadState('networkidle');
    }
    await page.screenshot({ path: testInfo.outputPath(`order-payment-${width}.png`), fullPage: true });
  }
  expect(consoleErrors.errors).toEqual([]);
});
