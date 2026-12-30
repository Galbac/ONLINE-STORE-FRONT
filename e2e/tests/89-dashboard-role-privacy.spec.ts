import { randomInt, randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

interface Actor { id: number; role: string; phone: string; password: string }
const actors: Actor[] = [];
let admin = '';
let api: APIRequestContext;

test.beforeAll(async ({ playwright }) => {
  const target = process.env.GROCERY_AUDIT_API_URL;
  if (!target) throw new Error('Requires GROCERY_AUDIT_API_URL for the dedicated local test API');
  const url = new URL(target);
  expect(['127.0.0.1', 'localhost']).toContain(url.hostname);
  expect(['18009', '18019', '18027', '18031']).toContain(url.port);
  api = await playwright.request.newContext({ baseURL: target });
  const login = await api.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  admin = (await login.json()).access_token as string;
  for (const role of ['content_manager', 'picker', 'courier', 'manager', 'admin']) {
    const phone = '+7996' + randomInt(10_000_000).toString().padStart(7, '0');
    const password = 'DashboardAudit' + randomUUID() + 'aA1';
    const response = await api.post('/api/admin/staff', {
      headers: { Authorization: `Bearer ${admin}` },
      data: { name: 'Dashboard privacy audit ' + role, phone, password, role },
    });
    expect(response.status()).toBe(201);
    actors.push({ id: (await response.json()).id as number, role, phone, password });
  }
});

test.afterAll(async () => {
  if (!api) return;
  for (const actor of actors) {
    const response = await api.delete(`/api/admin/staff/${actor.id}`, { headers: { Authorization: `Bearer ${admin}` } });
    expect(response.status()).toBe(200);
    expect((await api.get(`/api/admin/staff/${actor.id}`, { headers: { Authorization: `Bearer ${admin}` } })).status()).toBe(404);
  }
  await api.dispose();
});

for (const finance of [false, true]) {
  test(`${finance ? 'financial' : 'restricted'} dashboard respects server permissions and does not request forbidden metrics`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
    test.setTimeout(120_000);
    const selected = actors.filter(actor => ['manager', 'admin'].includes(actor.role) === finance);
    await context.addInitScript(() => {
      if (location.protocol === 'about:') return;
      const token = document.cookie.split('; ').find(cookie => cookie.startsWith('admin_access_token='))?.slice('admin_access_token='.length);
      if (token) sessionStorage.setItem('admin_access_token', decodeURIComponent(token));
      localStorage.setItem('pobeda_cookie_consent', 'accepted');
      localStorage.setItem('pwa_dismissed', String(Date.now()));
    });
    const forbiddenRequests: string[] = [];
    let currentRole = '';
    page.on('request', request => {
      if (!finance && /\/api\/admin\/dashboard\/(analytics|sales)(\?|$)/.test(request.url())) forbiddenRequests.push(currentRole + ': ' + request.url());
    });
    for (const actor of selected) {
      currentRole = actor.role;
      const login = await api.post('/api/admin/auth/login', { data: { login: actor.phone, password: actor.password } });
      expect(login.status()).toBe(200);
      const token = (await login.json()).access_token as string;
      const headers = { Authorization: `Bearer ${token}` };
      const summary = await api.get('/api/admin/dashboard', { headers });
      expect(summary.status()).toBe(200);
      const body = await summary.json();
      if (!finance) {
        expect(body.sales).toBeNull();
        expect(body.recent_orders).toEqual([]);
        expect(body.popular_products).toEqual([]);
        expect((await api.get('/api/admin/dashboard/analytics?period=week', { headers })).status()).toBe(403);
        expect((await api.get('/api/admin/dashboard/sales', { headers })).status()).toBe(403);
      } else expect(body.sales).not.toBeNull();
      await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
      for (const width of [390, 768, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        const navigation = await page.goto('/admin/dashboard');
        expect(navigation?.status()).toBe(200);
        if (!finance) {
          await expect(page.getByRole('heading', { name: 'Моя смена', exact: true })).toBeVisible();
          await expect(page.getByText('Выручка', { exact: true })).toHaveCount(0);
          await expect(page.getByText('Средний чек до возвратов', { exact: true })).toHaveCount(0);
          await expect(page.getByRole('button', { name: 'Аналитика и отчёты' })).toHaveCount(0);
          await expect(page.getByText(/Продажи сегодня/)).toHaveCount(0);
          if (actor.role === 'content_manager' && width >= 1024) {
            await expect(page.getByText('Контент-менеджер', { exact: true }).filter({ visible: true })).toBeVisible();
          }
          const stock = page.locator('main a').filter({ has: page.getByText('Активных товаров', { exact: true }) });
          if (actor.role === 'content_manager') {
            await expect(stock).toContainText(Number(body.products.total_active).toLocaleString('ru-RU'));
            await expect(stock).toHaveAttribute('href', '/admin/products?is_active=true');
            await expect(page.locator('main a[href^="/admin/orders"]')).toHaveCount(0);
            await expect(page.getByRole('heading', { name: 'Работа с каталогом' })).toBeVisible();
            await expect(page.locator('main a[href="/admin/categories"]')).toBeVisible();
            await expect(page.locator('main a[href="/admin/uploads"]')).toBeVisible();
            await expect(page.getByRole('heading', { name: /^Малый остаток/ })).toBeVisible();
          } else {
            await expect(page.locator('main a[href^="/admin/products"]')).toHaveCount(0);
            const picking = actor.role === 'picker';
            const queue = picking ? 'assembly' : 'courier';
            const queuePath = '/admin/orders/' + queue;
            const result = await api.get('/api' + queuePath + (picking ? '' : '/queue') + '?limit=4', { headers });
            expect(result.status()).toBe(200);
            const orders = await result.json();
            expect(body.orders[queue + '_count']).toBe(orders.total);
            expect(body.orders[picking ? 'courier_count' : 'assembly_count']).toBeNull();
            await expect(page.getByRole('main').locator('.shift-ticket .shift-amount')).toHaveText(String(orders.total));
            await expect(page.locator(`main a[href^="${queuePath}?order="]`)).toHaveCount(orders.items.length);
            for (const order of orders.items) {
              const link = page.locator(`main a[href="${queuePath}?order=${order.id}"]`);
              await expect(link).toContainText(order.order_number);
              if (!picking && order.address?.street) await expect(link).toContainText(order.address.street);
              if (order.address?.apartment) await expect(link).not.toContainText('кв. ' + order.address.apartment);
              if (order.customer_phone) await expect(link).not.toContainText(order.customer_phone);
            }
          }
          expect(await navigation!.text()).not.toMatch(/today_amount|total_revenue|net_revenue/);
        } else {
          if (width < 1024) await page.getByRole('button', { name: 'Аналитика и отчёты' }).click();
          await expect(page.getByText('Выручка', { exact: true }).filter({ visible: true })).toBeVisible();
          await expect(page.getByRole('heading', { name: 'Обзор магазина', exact: true })).toHaveCount(0);
        }
        await page.waitForLoadState('networkidle');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await page.screenshot({ path: testInfo.outputPath(`dashboard-${actor.role}-${width}.png`), fullPage: true });
        // Уходим до смены ширины и роли, чтобы предыдущая панель не загружала новые ссылки.
        await page.goto('about:blank');
      }
    }
    expect(forbiddenRequests).toEqual([]);
    expect(consoleErrors.errors).toEqual([]);
    await testInfo.attach('owned-staff-fixtures', { body: JSON.stringify(actors.map(({ id, role }) => ({ id, role }))), contentType: 'application/json' });
  });
}
