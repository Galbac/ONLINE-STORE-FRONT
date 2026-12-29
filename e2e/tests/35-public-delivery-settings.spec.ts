import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('cart and drawer distinguish no free threshold, zero, a positive threshold, disabled delivery and failed options', async ({ page, context, baseURL }) => {
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token;
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    localStorage.setItem('pobeda_cart_store', JSON.stringify({ state: { freeDeliveryThreshold: 3000 }, version: 1 }));
  }, token);
  const summary = { items_count: 1, total_quantity: '1', subtotal: '5000', discount_amount: '0', promo_discount_amount: '0', final_price: '5000', delivery_price: null, has_warnings: false, warnings_count: 0, promo_code: null };
  const cart = { ...summary, id: 97101, items: [{ id: 97101, product_id: 97101, name: 'Контрольный товар доставки', preview_image_url: '/missing-product-97101.jpg', quantity: '1', unit: 'шт', price: '5000', total_price: '5000', final_price: '5000', is_available: true, stock_quantity: '10' }], warnings: [] };
  await context.route('**/missing-product-97101.jpg', route => route.abort());
  await context.route('**/api/cart**', route => {
    const path = new URL(route.request().url()).pathname;
    return path === '/api/cart' ? route.fulfill({ json: cart }) : path === '/api/cart/summary' ? route.fulfill({ json: summary }) : route.continue();
  });
  let threshold: string | null = null, enabled = true, failure = false;
  await context.route('**/api/delivery/options', route => failure
    ? route.fulfill({ status: 503, json: { detail: 'Тестовый отказ условий доставки' } })
    : route.fulfill({ json: { delivery: { enabled, title: 'Доставка', free_from_amount: threshold }, pickup: { enabled: true, title: 'Самовывоз' } } }));
  for (const scenario of [
    { threshold: null, enabled: true, failure: false, reached: false },
    { threshold: '0', enabled: true, failure: false, reached: true },
    { threshold: '6000', enabled: true, failure: false, reached: false },
    { threshold: '4000', enabled: true, failure: false, reached: true },
    { threshold: '0', enabled: false, failure: false, reached: false },
    { threshold: '0', enabled: true, failure: true, reached: false },
  ]) {
    threshold = scenario.threshold; enabled = scenario.enabled; failure = scenario.failure;
    await page.goto('/cart');
    const bill = page.getByRole('region', { name: 'Сводка заказа', exact: true });
    await expect(bill).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(bill.getByText('Бесплатно', { exact: true })).toHaveCount(0);
    await expect(bill.getByText('Уточним при оформлении', { exact: true })).toBeVisible();
    await expect(page.locator('main').getByText('Общий порог бесплатной доставки достигнут', { exact: true })).toHaveCount(scenario.reached ? 1 : 0);
    await expect(bill.getByText('Итого за товары', { exact: true })).toBeVisible();
    const items = page.getByRole('region', { name: 'Товары в корзине' });
    await expect(items.locator('img[src*="missing-product"]')).toHaveCount(0);
    if (threshold === '6000') {
      await expect(page.locator('main').getByText('Общий порог бесплатной доставки: 6 000 ₽', { exact: true })).toBeVisible();
      await expect(page.getByRole('progressbar', { name: 'Прогресс к бесплатной доставке' })).toHaveAttribute('aria-valuenow', '83');
    }
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('grocerystore:cart-drawer', { detail: { open: true } })));
    const drawer = page.getByRole('dialog', { name: 'Корзина', exact: true });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText('Контрольный товар доставки', { exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(drawer.locator('img[src*="missing-product"]')).toHaveCount(0);
    await expect(drawer.getByText('Общий порог бесплатной доставки достигнут', { exact: true })).toHaveCount(scenario.reached ? 1 : 0);
    if (threshold === '6000') await expect(drawer.getByText('До общего порога:', { exact: true })).toBeVisible();
    await drawer.getByRole('button', { name: 'Закрыть корзину', exact: true }).click();
  }
});

test('home delivery cards and header reflect actual configured thresholds, disabled methods and working hours', async ({ page, context, baseURL }) => {
  const adminAuth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(adminAuth.status()).toBe(200);
  const headers = { Authorization: `Bearer ${(await adminAuth.json()).access_token}` };
  const original = await (await page.request.get('/api/admin/delivery/settings', { headers })).json();
  const customerAuth = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  const token = (await customerAuth.json()).access_token;
  const store = (await (await page.request.get('/api/delivery/pickup-points')).json()).items[0];
  await context.addCookies([
    { name: 'access_token', value: token, url: new URL(baseURL!).origin },
    { name: 'current_store_id', value: String(store.id), url: new URL(baseURL!).origin },
  ]);
  await context.addInitScript(({ token, store }) => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, { token, store });
  await page.setViewportSize({ width: 1440, height: 1000 });
  try {
    for (const scenario of [
      { free_delivery_from: null, delivery_enabled: true, pickup_enabled: true },
      { free_delivery_from: '0', delivery_enabled: true, pickup_enabled: true },
      { free_delivery_from: '3000', delivery_enabled: false, pickup_enabled: false },
    ]) {
      expect((await page.request.patch('/api/admin/delivery/settings', { headers, data: { ...scenario, min_order_amount: '0' } })).status()).toBe(200);
      const options = await (await page.request.get('/api/delivery/options')).json();
      await page.goto('/');
      const delivery = page.getByRole('heading', { name: options.delivery.title, exact: true }).locator('..').locator('..');
      const pickup = page.getByRole('heading', { name: options.pickup.title, exact: true }).locator('..').locator('..');
      await expect(delivery).toBeVisible();
      await expect(delivery).not.toContainText('45–60 мин');
      await expect(pickup).not.toContainText('Готов через 15 минут');
      await expect(page.getByRole('banner').getByText('Заказы онлайн 24/7', { exact: true })).toHaveCount(0);
      await page.getByRole('contentinfo').getByRole('button', { name: 'График работы' }).click();
      const schedule = page.getByRole('dialog', { name: 'Режим работы магазина' });
      await expect(schedule).toContainText(store.name);
      await expect(schedule).toContainText(store.address);
      if (store.working_hours) await expect(schedule).toContainText(store.working_hours);
      await schedule.getByRole('button', { name: 'Закрыть график работы' }).click();
      if (!scenario.delivery_enabled) {
        await expect(delivery).toContainText('Временно недоступна');
        await expect(pickup.getByRole('link', { name: 'Выбрать пункт самовывоза' })).toHaveCount(0);
      } else if (scenario.free_delivery_from === null) {
        await expect(delivery).not.toContainText('бесплатная доставка');
        await expect(delivery.getByRole('progressbar')).toHaveCount(0);
      } else {
        await expect(delivery).toContainText('Бесплатно по общему тарифу');
        await expect(delivery.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
      }
    }
  } finally {
    expect((await page.request.patch('/api/admin/delivery/settings', { headers, data: {
      delivery_enabled: original.delivery_enabled, pickup_enabled: original.pickup_enabled,
      min_order_amount: original.min_order_amount, free_delivery_from: original.free_delivery_from,
    } })).status()).toBe(200);
  }
});
