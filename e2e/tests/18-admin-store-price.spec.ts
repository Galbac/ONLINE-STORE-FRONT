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
  let removed = false;
  try {
    await page.goto(`/admin/login?next=${encodeURIComponent('/admin/products/' + product.id)}`);
    await page.locator('[name=login]:visible').fill('+79990000001');
    await page.locator('[name=password]:visible').fill('StrongPassword123');
    await page.locator('[type=submit]:visible').click();
    await page.waitForURL('**/admin/products/' + product.id);
    const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Цены и остатки по магазинам', exact: true }) });
    const globalQuantity = section.getByLabel('Количество, кг', { exact: true });
    const saveGlobal = section.getByRole('button', { name: 'Сохранить общий остаток' });
    await expect(globalQuantity).toHaveValue('10');
    await globalQuantity.fill('10,125');
    await expect(globalQuantity).toHaveValue('10.125');
    await section.getByLabel('Причина изменения', { exact: true }).fill('Инвентаризация');
    const patch = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === `/api/admin/products/${product.id}/stock`);
    await saveGlobal.click();
    const updated = await patch;
    expect(updated.status()).toBe(200);
    expect(updated.request().postDataJSON()).toEqual({ stock_quantity: '10.125', reason: 'Инвентаризация' });
    await expect(section.getByText(/Общий остаток сохранён/)).toBeVisible();
    await page.reload();
    await expect(globalQuantity).toHaveValue('10.125');
    const form = section.locator('fieldset').filter({ has: page.getByRole('heading', { name: store.name, exact: true }) });
    await expect(form).toBeVisible();
    const catalog = form.locator('p').filter({ hasText: 'Цена в каталоге' });
    await expect(catalog).toBeVisible();
    await form.getByRole('checkbox').uncheck();
    const stockInput = form.locator('[name=stock_quantity]');
    const priceInput = form.locator('[name=price]');
    await stockInput.clear();
    await stockInput.pressSequentially('3,125');
    await expect(stockInput).toHaveValue('3.125');
    await priceInput.clear();
    await page.keyboard.insertText('209,75');
    await expect(priceInput).toHaveValue('209.75');
    for (const [field, raw] of [[stockInput, '0.1234'], [priceInput, '1.234'], [priceInput, '-20']] as const) {
      await field.fill(raw);
      await expect(field).toHaveValue(raw);
      expect(await field.evaluate((input: HTMLInputElement) => input.checkValidity())).toBe(false);
    }
    await stockInput.fill('3,125');
    await priceInput.fill('209,75');
    const notice = section.getByText(/Сейчас общий остаток 10,125 кг/);
    await expect(notice).toBeVisible();
    await form.locator('[name=old_price]').fill('209.75');
    await section.getByRole('button', { name: 'Сохранить цены и остатки', exact: true }).click();
    const error = form.getByRole('alert');
    await expect(error).toContainText('Цена до скидки должна быть выше текущей');
    await expect(error).toBeFocused();
    await expect(error).toBeInViewport();
    await form.locator('[name=old_price]').fill('299,99');
    await expect(error).toHaveCount(0);
    const save = async () => {
      const response = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === `/api/admin/products/${product.id}/stores/${store.id}`);
      await section.getByRole('button', { name: 'Сохранить цены и остатки', exact: true }).click();
      const saved = await response;
      expect(saved.status()).toBe(200);
      return saved.json();
    };
    await expect(catalog).toHaveCount(0);
    await expect(form.getByText('Цена в каталоге обновится после сохранения')).toBeVisible();
    const custom = await save();
    const price = (value: string) => Number(value).toLocaleString('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2 });
    await expect(catalog).toContainText(price(custom.customer_price));
    await expect(notice).toHaveCount(0);
    await expect(saveGlobal).toHaveCount(0);
    expect(Number(custom.price)).toBe(209.75);
    expect(Number(custom.stock_quantity)).toBe(3.125);
    expect(custom.uses_base_price).toBe(false);
    await page.reload();
    await expect(form.locator('[name=price]')).toHaveValue('209.75');
    await expect(form.locator('[name=stock_quantity]')).toHaveValue('3.125');
    await form.getByRole('checkbox').check();
    const base = await save();
    expect(base.uses_base_price).toBe(true);
    await expect(catalog).toContainText(price(base.customer_price));
    expect(Number(base.price)).toBe(125.25);
    await expect(form.locator('[name=price]')).toHaveValue('125.25');
    await expect(form.locator('[name=old_price]')).toHaveValue('');
    await expect(form.locator('[name=price]')).toBeDisabled();
    await page.reload();
    await expect(form.locator('[name=price]')).toHaveValue('125.25');
    await expect(form.locator('[name=stock_quantity]')).toHaveValue('3.125');
    const name = page.locator('input[name=name]').first();
    const customerLogin = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
    expect(customerLogin.status()).toBe(200);
    const token = (await customerLogin.json()).access_token as string;
    const origin = new URL(page.url()).origin;
    await context.addCookies([
      { name: 'access_token', value: token, url: origin },
      { name: 'current_store_id', value: String(store.id), url: origin },
    ]);
    const shopper = await context.newPage();
    await shopper.addInitScript(({ token, store }) => {
      if (location.protocol === 'about:') return;
      localStorage.setItem('access_token', token);
      localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
    }, { token, store });
    await shopper.goto(`/product/${product.slug}`);
    await expect(shopper.getByRole('heading', { name: product.name })).toBeVisible();
    await expect(form.locator('[name=stock_quantity]')).toBeEnabled();
    if (!await name.isVisible()) await page.locator('summary').filter({ hasText: 'Основное' }).click();
    await name.fill('Черновик названия');
    await form.locator('[name=stock_quantity]').fill('7');
    expect((await page.request.delete(`/api/admin/products/${product.id}`, { headers })).status()).toBe(200);
    removed = true;
    await expect(page.getByRole('alert').filter({ hasText: 'Товар удалён' })).toBeVisible({ timeout: 18000 });
    await expect(name).toBeDisabled();
    await expect(name).toHaveValue('Черновик названия');
    await expect(form.locator('[name=stock_quantity]')).toHaveValue('7');
    await expect(form.locator('[name=stock_quantity]')).toBeDisabled();
    await expect(page.locator('[data-quick-save]').first()).toBeDisabled();
    await expect(shopper.getByRole('heading', { name: 'Товар больше недоступен' })).toBeVisible({ timeout: 18000 });
    await expect(shopper.getByRole('link', { name: 'Перейти в каталог' })).toHaveAttribute('href', '/catalog');
    await page.getByRole('link', { name: 'К списку', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/products$/);
    await page.goto(`/admin/products/${product.id}`);
    await expect(page.getByRole('heading', { name: 'Товар не найден' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'К списку товаров' })).toHaveAttribute('href', '/admin/products');
  } finally {
    if (!removed) expect((await page.request.delete(`/api/admin/products/${product.id}`, { headers })).status()).toBe(200);
  }
});
