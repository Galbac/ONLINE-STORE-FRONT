import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('checkout sends no date or slot when intervals are disabled, supports both methods, and restores validation when enabled', async ({ page, context, baseURL, consoleErrors }) => {
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token;
  const user = await (await page.request.get('/api/users/me', { headers: { Authorization: `Bearer ${token}` } })).json();
  await context.route('**/api/users/me', route => route.fulfill({ json: { ...user, name: 'Покупатель без почты', email: null } }));
  const store = (await (await page.request.get('/api/delivery/pickup-points')).json()).items[0];
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }, { name: 'current_store_id', value: String(store.id), url: new URL(baseURL!).origin }]);
  await context.addInitScript(({ token, store }) => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, { token, store });
  const summary = { items_count: 1, total_quantity: '1', subtotal: '1500', discount_amount: '0', promo_discount_amount: '0', final_price: '1500', delivery_price: null, has_warnings: false, warnings_count: 0, promo_code: null };
  const cart = { ...summary, id: 97001, items: [{ id: 97001, product_id: 97001, name: 'Контрольный товар', quantity: '1', unit: 'шт', price: '1500', total_price: '1500', final_price: '1500', is_available: true, stock_quantity: '10' }], warnings: [] };
  await context.route('**/api/cart**', route => {
    const path = new URL(route.request().url()).pathname;
    return path === '/api/cart' ? route.fulfill({ json: cart }) : path === '/api/cart/summary' ? route.fulfill({ json: summary }) : route.continue();
  });
  const addresses = [1, 2].map(id => ({ id: 98000 + id, city: 'Новый настроенный город', street: 'Контрольная улица', house: String(id), apartment: null, title: `Адрес ${id}`, is_default: id === 1 }));
  await context.route('**/api/profile/addresses', route => route.fulfill({ json: { items: addresses } }));
  let slotsEnabled = false;
  let slotRequests = 0;
  const submitted: Record<string, unknown>[] = [];
  await context.route('**/api/delivery/options', route => route.fulfill({ json: {
    delivery: { enabled: true, title: 'Курьерская доставка', min_order_amount: '100', base_price: '37.25', has_time_slots: slotsEnabled },
    pickup: { enabled: true, title: 'Самовывоз', price: '0', has_pickup_points: true, has_time_slots: slotsEnabled },
  } }));
  await context.route('**/api/delivery/time-slots?*', route => {
    slotRequests++;
    return route.fulfill({ json: { date: new URL(route.request().url()).searchParams.get('date'), delivery_type: new URL(route.request().url()).searchParams.get('delivery_type'), items: [] } });
  });
  await context.route('**/api/delivery/calculate', route => route.fulfill({ json: {
    available: true, delivery_price: '37.25', min_order_amount: '100', message: 'Получение доступно',
  } }));
  await context.route('**/api/orders*', route => {
    if (route.request().method() !== 'POST' || new URL(route.request().url()).pathname !== '/api/orders') return route.continue();
    submitted.push(route.request().postDataJSON());
    return route.fulfill({ status: 400, json: { detail: 'Контрольная ошибка после отправки без интервала' } });
  });
  await page.goto('/checkout');
  const submit = page.locator('#checkout-step-6').getByRole('button', { name: 'Создать заказ', exact: true });
  await expect(submit).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Следующий месяц', exact: true })).toHaveCount(0);
  await expect(page.getByText('Оформление без выбора даты и времени получения.', { exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Имя', exact: true }).fill('Покупатель без интервала');
  for (const method of ['delivery', 'pickup']) {
    if (method === 'pickup') await page.getByRole('button', { name: /^Самовывоз/ }).click();
    await expect(submit).toBeEnabled();
    const response = page.waitForResponse(response => new URL(response.url()).pathname === '/api/orders' && response.request().method() === 'POST');
    await submit.click();
    expect((await response).status()).toBe(400);
    await expect(page.getByText('Контрольная ошибка после отправки без интервала', { exact: true })).toBeVisible();
    const body = submitted.at(-1)!;
    expect(body.delivery_type).toBe(method);
    expect(body.delivery_date).toBeNull();
    expect(body.delivery_time_slot_id).toBeNull();
  }
  expect(slotRequests).toBe(0);
  expect(submitted).toHaveLength(2);
  slotsEnabled = true;
  await page.reload();
  await expect(submit).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Следующий месяц', exact: true })).toBeVisible();
  await expect(page.getByText('Оформление без выбора даты и времени получения.', { exact: true })).toHaveCount(0);
  await submit.click();
  await expect(page.getByText('Заполните обязательные поля, выделенные красным.', { exact: true })).toBeVisible();
  expect(slotRequests).toBeGreaterThan(0);
  expect(submitted).toHaveLength(2);
  expect(consoleErrors.errors).toEqual([]);
});
