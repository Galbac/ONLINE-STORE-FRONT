import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('payment returns discard provider parameters and require login for the order list', async ({ request, baseURL }) => {
  for (const path of ['/payment/success', '/payment/fail']) {
    for (const method of ['GET', 'POST']) {
      const result = await request.fetch(path + '?InvId=77&next=/other', { method, maxRedirects: 0 });
      expect(result.status()).toBe(303);
      expect(result.headers()['cache-control']).toContain('no-store');
      expect(result.headers()['referrer-policy']).toBe('no-referrer');
      const target = new URL(result.headers().location!, result.url());
      expect(target.href).toBe(new URL('/profile/orders', baseURL).href);
      const guest = await request.get(target.href, { maxRedirects: 0 });
      expect(guest.status()).toBe(307);
      const login = new URL(guest.headers().location!, target);
      expect(login.pathname).toBe('/login');
      expect(login.searchParams.get('next')).toBe('/profile/orders');
    }
  }
});

test('both payment outcomes open current server orders without changing payment state', async ({ customer, consoleErrors }, testInfo) => {
  const { page, headers } = customer;
  const mutations: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/payments/') && request.method() !== 'GET') mutations.push(path);
  });
  const orders = async () => {
    const response = await page.request.get('/api/profile/orders?limit=1&offset=0', { headers });
    expect(response.status()).toBe(200);
    const item = (await response.json()).items[0];
    expect(item.id).toBeGreaterThan(0);
    return { id: item.id, number: item.order_number, payment: item.payment_status, status: item.status };
  };
  const expected = await orders();
  for (const path of ['/payment/success', '/payment/fail']) {
    if (path.endsWith('success')) {
      await page.goto(path + '?InvId=77&OutSum=1');
    } else {
      await page.goto('/profile');
      const returned = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === path);
      await page.evaluate(action => {
        const form = document.createElement('form');
        form.action = action;
        form.method = 'post';
        document.body.append(form);
        form.submit();
      }, path);
      expect((await returned).status()).toBe(303);
      await page.waitForURL('**/profile/orders');
    }
    await expect(page.getByRole('heading', { name: 'Мои заказы', exact: true })).toBeVisible();
    await expect(page.getByRole('main')).toContainText(expected.number);
    expect(new URL(page.url()).pathname).toBe('/profile/orders');
    expect(new URL(page.url()).search).toBe('');
    expect(await orders()).toEqual(expected);
  }
  expect(mutations).toEqual([]);
  expect(consoleErrors.errors).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath('payment-return.png') });
});
