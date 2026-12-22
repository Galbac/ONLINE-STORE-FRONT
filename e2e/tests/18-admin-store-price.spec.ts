import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('store prices and stock match the saved API response when returning to the base price', async ({ page, context }) => {
  await context.addInitScript(() => { if (window.top === window) localStorage.setItem('pobeda_cookie_consent', 'accepted'); });
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  const headers = { Authorization: `Bearer ${(await auth.json()).access_token}` };
  const category = (await (await page.request.get('/api/categories')).json()).items[0];
  const store = (await (await page.request.get('/api/delivery/pickup-points')).json()).items[0];
  const suffix = Date.now().toString();
  const created = await page.request.post('/api/admin/products', { headers, data: {
    name: `Store price ${suffix}`, slug: `store-price-${suffix}`, category_id: category.id,
    price: '125.25', unit: 'кг', product_type: 'weight', quantity_step: '0.1', min_quantity: '0.1', stock_quantity: '10', low_stock_threshold: '0',
  } });
  expect(created.status()).toBe(201);
  const product = await created.json();
  try {
    await page.goto(`/admin/login?next=${encodeURIComponent('/admin/products/' + product.id)}`);
    await page.locator('[name=login]:visible').fill('+79990000001');
    await page.locator('[name=password]:visible').fill('StrongPassword123');
    await page.locator('[type=submit]:visible').click();
    await page.waitForURL('**/admin/products/' + product.id);
    const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Цены и остатки по магазинам', exact: true }) });
    const form = section.locator('fieldset').filter({ has: page.getByRole('heading', { name: store.name, exact: true }) });
    await expect(form).toBeVisible();
    await form.getByRole('checkbox').uncheck();
    await form.locator('[name=stock_quantity]').fill('3.125');
    await form.locator('[name=price]').fill('209.75');
    await form.locator('[name=old_price]').fill('299.99');
    const save = async () => {
      const response = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === `/api/admin/products/${product.id}/stores/${store.id}`);
      await section.getByRole('button', { name: 'Сохранить цены и остатки', exact: true }).click();
      const saved = await response;
      expect(saved.status()).toBe(200);
      return saved.json();
    };
    const custom = await save();
    expect(Number(custom.price)).toBe(209.75);
    expect(Number(custom.stock_quantity)).toBe(3.125);
    expect(custom.uses_base_price).toBe(false);
    await page.reload();
    await expect(form.locator('[name=price]')).toHaveValue('209.75');
    await expect(form.locator('[name=stock_quantity]')).toHaveValue('3.125');
    await form.getByRole('checkbox').check();
    const base = await save();
    expect(base.uses_base_price).toBe(true);
    expect(Number(base.price)).toBe(125.25);
    await expect(form.locator('[name=price]')).toHaveValue('125.25');
    await expect(form.locator('[name=old_price]')).toHaveValue('');
    await expect(form.locator('[name=price]')).toBeDisabled();
    await page.reload();
    await expect(form.locator('[name=price]')).toHaveValue('125.25');
    await expect(form.locator('[name=stock_quantity]')).toHaveValue('3.125');
  } finally {
    expect((await page.request.delete(`/api/admin/products/${product.id}`, { headers })).status()).toBe(200);
  }
});
