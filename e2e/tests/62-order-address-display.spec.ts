import { openOrderPane } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('complete and nullable address response fields render without clipping in both order views', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(90_000);
  const unneededPrefetches: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (request.headers()['next-router-prefetch'] === '1'
      && (path.startsWith('/product/') || ['/profile/favorites', '/profile/notifications', '/checkout'].includes(path))) {
      unneededPrefetches.push(path);
    }
  });
  const login = async (phone: string) => {
    const response = await page.request.post('/api/auth/login', { data: { login: phone, password: 'StrongPassword123' } });
    expect(response.status()).toBe(200);
    return (await response.json()).access_token as string;
  };
  const customer = await login('+79990000003');
  const admin = await login('+79990000001');
  const customerHeaders = { Authorization: `Bearer ${customer}` };
  const history = await page.request.get('/api/profile/orders?status=new&limit=1', { headers: customerHeaders });
  expect(history.status()).toBe(200);
  const order = (await history.json()).items[0];
  expect(order?.status).toBe('new');
  const id = order.id;
  const customerResponse = await page.request.get(`/api/orders/${id}`, { headers: customerHeaders });
  const adminResponse = await page.request.get(`/api/admin/orders/${id}`, { headers: { Authorization: `Bearer ${admin}` } });
  expect(customerResponse.status()).toBe(200);
  expect(adminResponse.status()).toBe(200);
  const customerOrder = await customerResponse.json();
  const adminOrder = await adminResponse.json();
  await context.addCookies([
    { name: 'access_token', value: customer, url: new URL(baseURL!).origin },
    { name: 'admin_access_token', value: admin, url: new URL(baseURL!).origin },
  ]);
  await context.addInitScript(({ customer, admin }) => {
    localStorage.setItem('access_token', customer);
    sessionStorage.setItem('admin_access_token', admin);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, { customer, admin });
  const address = {
    id: 1, city: 'Г'.repeat(100), street: 'У'.repeat(150), house: 'Ж'.repeat(50),
    building: 'КОРПУС' + 'Б'.repeat(44), apartment: 'К'.repeat(50),
    entrance: 'ПОДЪЕЗД' + 'П'.repeat(43), floor: 'ЭТАЖ' + 'Э'.repeat(46),
    intercom: 'ДОМОФОН' + 'Д'.repeat(43), comment: 'О'.repeat(500),
  };
  const optional = ['building', 'apartment', 'entrance', 'floor', 'intercom', 'comment'] as const;
  let nullable = false;
  // Response fixtures isolate rendering and null handling; real checkout/SQL roundtrips are tested separately.
  const responseAddress = () => nullable ? { ...address, ...Object.fromEntries(optional.map(field => [field, null])) } : address;
  await page.route(`**/api/orders/${id}`, route => route.fulfill({ json: { ...customerOrder, delivery_type: 'delivery', address: responseAddress(), pickup_point: null } }));
  await page.route(`**/api/admin/orders/${id}`, route => route.fulfill({ json: { ...adminOrder, delivery_type: 'delivery', address: responseAddress(), pickup_point: null } }));
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const nullFields of [false, true]) {
      nullable = nullFields;
      for (const target of ['admin', 'customer']) {
        await page.goto(target === 'customer' ? `/profile/orders/${id}` : `/admin/orders/${id}`);
        if (target === 'admin') {
          // The first admin render comes from SSR; a stubbed save triggers the client reader without changing the database.
          await openOrderPane(page, 'Клиент');
          const form = page.locator('main:visible form').filter({ has: page.locator('[name=internal_comment]') });
          await form.locator('[name=internal_comment]').fill('Проверка адреса');
          const save = form.getByRole('button', { name: 'Сохранить', exact: true });
          await expect(save).toBeVisible();
          await save.click();
          await expect(save).toBeDisabled();
        }
        const destination = page.locator(target === 'customer' ? 'main p' : 'main span').filter({ hasText: address.street });
        await expect(destination).toHaveCount(1);
        for (const value of [address.city, address.street, address.house]) await expect(destination).toContainText(value);
        for (const field of optional) {
          if (nullable) await expect(destination).not.toContainText(address[field]);
          else await expect(destination).toContainText(address[field]);
        }
        const metrics = await destination.evaluate(element => {
          const box = element.getBoundingClientRect();
          return { left: box.left, right: box.right, width: innerWidth, scroll: element.scrollWidth, client: element.clientWidth };
        });
        await testInfo.attach(`${target}-${width}-${nullable ? 'null' : 'full'}-address-metrics`, { body: JSON.stringify(metrics), contentType: 'application/json' });
        expect(metrics.left).toBeGreaterThanOrEqual(0);
        expect(metrics.right).toBeLessThanOrEqual(width + 1);
        expect(metrics.scroll).toBeLessThanOrEqual(metrics.client + 1);
        await page.screenshot({ path: testInfo.outputPath(`${target}-${width}-${nullable ? 'null' : 'full'}-address.png`), fullPage: true });
      }
    }
  }
  expect(consoleErrors.errors).toEqual([]);
  expect(unneededPrefetches).toEqual([]);
});
