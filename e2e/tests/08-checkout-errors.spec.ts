import { test, expect } from '../helpers/test-base';
import { formatPhoneMask } from '../../src/shared/lib/format/phone';

test.use({ serviceWorkers: 'block' });

test('checkout distinguishes account denial from phone verification and preserves keyboard focus', async ({ page, context, baseURL }, testInfo) => {
  test.setTimeout(90000);
  const login = async (phone: string) => {
    const response = await page.request.post('/api/auth/login', { data: { login: phone, password: 'StrongPassword123' } });
    expect(response.status()).toBe(200);
    return (await response.json()).access_token as string;
  };
  const admin = await login('+79990000001');
  const token = await login('+79990000003');
  const adminHeaders = { Authorization: `Bearer ${admin}` };
  const userHeaders = { Authorization: `Bearer ${token}` };
  const identity = await page.request.get("/api/auth/me", { headers: userHeaders });
  expect(identity.status()).toBe(200);
  const accountPhone = (await identity.json()).phone as string;
  const categories = await (await page.request.get('/api/categories')).json();
  const stores = await (await page.request.get('/api/delivery/pickup-points')).json();
  const store = stores.items.find((item: { is_warehouse?: boolean }) => !item.is_warehouse) ?? stores.items[0];
  expect(store).toBeTruthy();
  const suffix = Date.now();
  const created = await page.request.post('/api/admin/products', { headers: adminHeaders, data: {
    name: `Checkout error regression ${suffix}`, slug: `checkout-error-${suffix}`, category_id: categories.items[0].id,
    price: '5000', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 10, low_stock_threshold: 0,
  } });
  expect(created.status()).toBe(201);
  const product = await created.json();
  const cartPath = `/api/cart?store_id=${store.id}`;
  try {
    expect((await page.request.patch(`/api/admin/products/${product.id}/stores/${store.id}`, { headers: adminHeaders, data: { stock_quantity: 10, price: '5000' } })).status()).toBe(200);
    await page.request.delete(cartPath, { headers: userHeaders });
    expect((await page.request.post(`/api/cart/items?store_id=${store.id}`, { headers: userHeaders, data: { product_id: product.id, quantity: 1 } })).status()).toBe(201);
    const base = new URL(baseURL ?? 'http://localhost:3000');
    await context.addCookies([{ name: 'access_token', value: token, url: base.origin }, { name: 'current_store_id', value: String(store.id), url: base.origin }]);
    await context.addInitScript(({ token, store }) => {
      localStorage.setItem('access_token', token);
      localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
      localStorage.setItem('pobeda_cookie_consent', 'accepted');
      localStorage.setItem('pwa_dismissed', String(Date.now()));
    }, { token, store });
    let phoneRequired = false;
    await page.route('**/api/orders*', route => route.request().method() === 'POST' && new URL(route.request().url()).pathname === '/api/orders'
      ? route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify(phoneRequired
        ? { code: 'PHONE_VERIFICATION_REQUIRED', detail: 'Для оплаты при получении требуется подтверждение номера телефона' }
        : { detail: 'Пользователь заблокирован или удалён' }) })
      : route.continue());
    await page.route('**/api/users/phone/send-otp', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'SMS временно недоступны' }) }));
    await page.goto('/checkout');
    await page.getByRole('button', { name: /^Самовывоз/ }).click();
    await page.getByRole('button', { name: /^При получении/ }).click();
    await page.getByRole('button', { name: 'Следующий месяц', exact: true }).click();
    await page.getByRole('button', { name: '1', exact: true }).click();
    await page.locator('button:not([disabled])').filter({ hasText: /\d{2}:\d{2}\s*[–-]\s*\d{2}:\d{2}/ }).first().click();
    const submit = page.getByRole('button', { name: 'Создать заказ', exact: true });
    await submit.click();
    await expect(page.getByText('Пользователь заблокирован или удалён', { exact: true })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Подтверждение номера телефона' })).toHaveCount(0);
    const contactPhone = '+79948001234';
    expect(contactPhone).not.toBe(accountPhone);
    await page.locator('#checkout-step-1 input[type=tel]').fill(contactPhone);
    phoneRequired = true;
    for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await submit.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Подтверждение номера телефона', exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(formatPhoneMask(accountPhone));
    await expect(dialog).not.toContainText(formatPhoneMask(contactPhone));
    await expect(dialog.getByRole('alert')).toContainText('SMS временно недоступны');
    for (const key of [...Array<string>(12).fill('Tab'), ...Array<string>(6).fill('Shift+Tab')]) {
      await page.keyboard.press(key);
      expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
    }
    await page.screenshot({ path: testInfo.outputPath(`account-phone-verification-${width}.png`), fullPage: true });
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(submit).toBeFocused();
    }
  } finally {
    await page.request.delete(cartPath, { headers: userHeaders });
    await page.request.delete(`/api/admin/products/${product.id}`, { headers: adminHeaders });
  }
});
