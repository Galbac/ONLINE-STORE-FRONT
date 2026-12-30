import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('order progress describes the actual receiving method and fulfillment stage', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(120000);
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  const response = await page.request.get('/api/profile/orders?limit=1', { headers: { Authorization: `Bearer ${token}` } });
  expect(response.status()).toBe(200);
  const list = await response.json();
  const order = list.items[0];
  expect(order.id).toBeGreaterThan(0);
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
  }, token);
  const cases = [
    ['pickup', 'completed', 'Заказ получен', 'Завершен'],
    ['pickup', 'ready_for_pickup', 'Заказ готов к выдаче в магазине', 'Шаг 4 из 5'],
    ['pickup', 'assembled', 'Заказ собран. Дождитесь сообщения о готовности к выдаче', 'Шаг 3 из 5'],
    ['delivery', 'delivered', 'Заказ успешно доставлен', 'Завершен'],
    ['delivery', 'delivering', 'Курьер в пути', 'Шаг 4 из 5'],
    ['delivery', 'assembled', 'Заказ собран и ожидает курьера', 'Шаг 3 из 5'],
    ['pickup', 'confirmed', 'Заказ подтверждён, готовимся к сборке', 'Шаг 2 из 5'],
    ['delivery', 'assembling', 'Собираем ваш заказ', 'Шаг 3 из 5'],
    ['pickup', 'awaiting_confirmation', 'Ожидаем подтверждения магазина', 'Шаг 1 из 5'],
  ] as const;
  let receiving: string = 'pickup', currentStatus: string = 'completed';
  await page.route('**/api/profile/orders?*', route => route.fulfill({ json: {
    ...list, total: 1, status_counts: { [currentStatus]: 1 },
    items: [{ ...order, delivery_type: receiving, status: currentStatus, payment_method: 'on_delivery', payment_status: 'paid' }],
  } }));
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const [type, status, description, progress] of cases) {
      receiving = type;
      currentStatus = status;
      await page.goto('/profile/orders');
      const card = page.locator('main article').filter({ hasText: order.order_number });
      await expect(card).toContainText(description);
      await expect(card.getByText(progress, { exact: true })).toBeVisible();
      if (type === 'pickup') await expect(card).not.toContainText('Курьер');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`${type}-${status}-${width}.png`), fullPage: true });
      await page.waitForLoadState('networkidle');
    }
  }
  expect(consoleErrors.errors).toEqual([]);
});

test('order from a push reads only the notification linked to that order', async ({ customer, consoleErrors }) => {
  const { page, headers } = customer;
  const response = await page.request.get('/api/profile/orders?limit=1', { headers });
  expect(response.status()).toBe(200);
  const [order] = (await response.json()).items;
  const reads: string[] = [];
  await page.route('**/api/notifications/**', route => {
    if (route.request().method() !== 'PATCH') return route.continue();
    const url = new URL(route.request().url());
    reads.push(url.pathname + url.search);
    return route.fulfill({ json: { id: 4123, is_read: true, order_id: order.id } });
  });
  const path = '/profile/orders/' + order.id;
  await page.goto(path + '?notice=4123');
  const heading = page.getByRole('heading').filter({ hasText: order.order_number }).first();
  await expect(heading).toBeVisible();
  await expect.poll(() => reads).toEqual(['/api/notifications/4123/read?order_id=' + order.id]);
  await page.goto(path + '?notice=broken');
  await expect(heading).toBeVisible();
  await page.goto(path);
  await expect(heading).toBeVisible();
  expect(reads).toHaveLength(1);
  expect(consoleErrors.errors).toEqual([]);
});
