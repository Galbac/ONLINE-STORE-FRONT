import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const method of ['delivery', 'pickup'] as const) {
  test(`${method}: an absent location prompts for input without sending an invalid quote`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
    const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
    expect(auth.status()).toBe(200);
    const token = (await auth.json()).access_token;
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
      localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
    }, { token, store });
    const summary = { items_count: 1, total_quantity: '1', subtotal: '1500', discount_amount: '0', promo_discount_amount: '0', final_price: '1500', delivery_price: null, has_warnings: false, warnings_count: 0, promo_code: null };
    const cart = { ...summary, id: 97001, items: [{ id: 97001, product_id: 97001, name: 'Контрольный товар', quantity: '1', unit: 'шт', price: '1500', total_price: '1500', final_price: '1500', is_available: true, stock_quantity: '10' }], warnings: [] };
    await context.route('**/api/cart**', route => {
      const path = new URL(route.request().url()).pathname;
      return path === '/api/cart' ? route.fulfill({ json: cart }) : path === '/api/cart/summary' ? route.fulfill({ json: summary }) : route.continue();
    });
    await context.route('**/api/profile/addresses*', route => route.fulfill({ json: { items: [], total: 0, limit: 50, offset: 0 } }));
    await context.route('**/api/delivery/pickup-points*', route => route.fulfill({ json: { items: method === 'delivery' ? [store] : [], total: method === 'delivery' ? 1 : 0, limit: 100, offset: 0 } }));
    await context.route('**/api/delivery/options', route => route.fulfill({ json: {
      delivery: { enabled: method === 'delivery', title: 'Доставка', min_order_amount: '0', has_time_slots: false },
      pickup: { enabled: true, title: 'Самовывоз', min_order_amount: '0', price: '0', has_time_slots: false, has_pickup_points: method === 'delivery' },
    } }));
    const quotes: unknown[] = [];
    let orders = 0;
    await context.route('**/api/delivery/calculate', route => {
      quotes.push(route.request().postDataJSON());
      return route.fulfill({ status: 400, json: { detail: 'Нельзя рассчитывать получение без выбранного адреса или пункта' } });
    });
    await context.route('**/api/orders', route => { orders += 1; return route.fulfill({ status: 400, json: { detail: 'Неожиданное создание заказа' } }); });
    await page.goto('/checkout');
    const submit = page.getByRole('button', { name: 'Создать заказ', exact: true });
    if (method === 'pickup') {
      await expect(page.getByRole('heading', { name: 'Сейчас нет доступных способов получения' })).toBeVisible();
      await expect(page.getByText('Товары остались в корзине.', { exact: false })).toBeVisible();
      await expect(submit).toHaveCount(0);
      await page.getByRole('button', { name: 'Обновить страницу' }).click();
      await page.waitForLoadState('networkidle');
      await expect(page.getByRole('heading', { name: 'Сейчас нет доступных способов получения' })).toBeVisible();
      expect(quotes).toEqual([]);
      expect(orders).toBe(0);
      expect(consoleErrors.errors).toEqual([]);
      return;
    }
    await expect(submit).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(quotes).toEqual([]);
    await expect(submit).toBeDisabled();
    await expect(page.getByRole('status').filter({ hasText: 'Добавьте или выберите адрес доставки.' })).toBeVisible();
    expect(quotes).toEqual([]);
    expect(orders).toBe(0);
    expect(consoleErrors.errors).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('missing-location-validation.png'), fullPage: true });
  });
}
