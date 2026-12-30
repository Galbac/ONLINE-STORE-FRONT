import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('product creation, store stock, activation and deletion refresh dashboard inventory after warm reads', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(180_000);
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  const headers = { Authorization: `Bearer ${token}` };
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
  page.on('dialog', dialog => dialog.accept());
  const counts = async () => {
    const response = await page.request.get('/api/admin/dashboard', { headers });
    expect(response.status()).toBe(200);
    const products = (await response.json()).products as { total_active: number; low_stock_count: number };
    for (const limit of [6, 100]) {
      const low = await page.request.get(`/api/admin/dashboard/low-stock?limit=${limit}&offset=0`, { headers });
      expect(low.status()).toBe(200);
      expect((await low.json()).total).toBe(products.low_stock_count);
    }
    return products;
  };
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const baseline = await counts();
    const suffix = `${Date.now()}-${width}`;
    const name = `000 Audit inventory ${suffix}`;
    let id: number | undefined;
    try {
      await page.goto('/admin/products/create');
      const form = page.locator('main form').filter({ has: page.locator('input[name=name]') }).first();
      await form.locator('[name=name]').fill(name);
      await form.locator('[name=slug]').fill(`audit-inventory-${suffix}`);
      if (width < 1024) await form.locator('summary').filter({ hasText: 'Цена и остатки' }).click();
      const price = form.locator('[name=price]');
      const oldPrice = form.locator('[name=old_price]');
      for (const invalid of ['-55', '1.234', '1.2.3']) {
        await price.fill(invalid);
        await expect(price).toHaveValue(invalid);
        expect(await price.evaluate((input: HTMLInputElement) => input.checkValidity())).toBe(false);
      }
      await oldPrice.fill('200.199');
      await price.fill('100,20');
      expect(await oldPrice.evaluate((input: HTMLInputElement) => input.checkValidity())).toBe(false);
      await expect(price).toHaveValue('100.20');
      await oldPrice.fill('100.20');
      await expect(oldPrice).toHaveJSProperty('validationMessage', 'Цена до скидки должна быть выше текущей.');
      await expect(form.locator('#product-price-hint')).toBeVisible();
      await price.fill('100');
      await expect(oldPrice).toHaveJSProperty('validationMessage', '');
      await expect(form.locator('#product-price-hint')).toBeHidden();
      await oldPrice.clear();
      await expect(form.locator('[name=stock_quantity]')).toHaveCount(0);
      await form.locator('[name=low_stock_threshold]').fill('5');
      const category = form.locator('[name=category_id]');
      await category.selectOption((await category.locator('option').nth(1).getAttribute('value'))!);
      const created = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/admin/products');
      await form.locator('button[type=submit]').first().click();
      const response = await created;
      expect(response.status()).toBe(201);
      await expect(page).toHaveURL(/\/admin\/products\/\d+$/);
      id = Number(new URL(page.url()).pathname.split('/').pop());
      const check = async (label: string, activeDelta: number, lowDelta: number, listed: boolean) => {
        const actual = await counts();
        expect(actual.total_active).toBe(baseline.total_active + activeDelta);
        expect(actual.low_stock_count).toBe(baseline.low_stock_count + lowDelta);
        await page.waitForLoadState('networkidle');
        await page.goto('/admin/dashboard');
        if (width < 1024) {
          await expect(page.getByRole('link', { name: /^К пополнению/ })).toContainText(String(actual.low_stock_count));
          await page.getByRole('button', { name: 'Аналитика и отчёты' }).click();
        }
        const widget = page.locator('section').filter({ has: page.getByRole('heading', { name: /^Малый остаток/ }) });
        await expect(widget).toContainText(`${actual.low_stock_count} шт.`);
        await expect(widget.getByText(name, { exact: true })).toHaveCount(listed ? 1 : 0);
        await page.waitForLoadState('networkidle');
        await page.screenshot({ path: testInfo.outputPath(`${width}-${label}.png`), fullPage: true, scale: 'css', animations: 'disabled' });
      };
      await check('created', 1, 1, true);
      for (const quantity of ['20', '0']) {
        await page.goto(`/admin/products/${id}`);
        const stores = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Цены и остатки по магазинам', exact: true }) });
        const store = stores.locator('form').first();
        await page.getByRole('link', {name: 'Цены и остатки', exact: true}).click();
        await expect(stores.getByRole('heading').first()).toBeInViewport();
        const search = store.getByRole('searchbox');
        await expect(store.locator('fieldset').first()).toBeVisible();
        const hasSearch = (await store.locator('fieldset').count()) > 1;
        if (hasSearch) {
          await search.fill('Нет такого магазина ' + suffix);
          await expect(store.getByText('Магазины не найдены')).toBeVisible();
          await search.clear();
        }
        await store.locator('[name=stock_quantity]').first().fill(quantity);
        if (hasSearch) {
          await search.fill('Нет такого магазина ' + suffix);
          await expect(store.locator('fieldset')).toHaveCount(1);
          await expect(store.getByText('Не сохранено', {exact: true})).toBeVisible();
          await store.getByRole('button', { name: 'Очистить поиск магазина' }).click();
          await expect(store.locator('[name=stock_quantity]').first()).toHaveValue(quantity);
        }
        await expect(page.locator('html')).toHaveAttribute('data-live', '1');
        const catalogChanged = page.evaluate(() => new Promise<void>(resolve => {
          document.addEventListener('grocery-live:catalog', () => resolve(), { once: true });
        }));
        const saved = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname.startsWith(`/api/admin/products/${id}/stores/`));
        await store.getByRole('button', { name: 'Сохранить цены и остатки', exact: true }).click();
        expect((await saved).status()).toBe(200);
        await catalogChanged;
        await expect(store.locator('[name=stock_quantity]').first()).toBeEnabled();
        await expect(store.locator('[name=stock_quantity]').first()).toHaveValue(quantity);
        await check(`stock-${quantity}`, 1, quantity === '0' ? 1 : 0, quantity === '0');
      }
      for (const active of [false, true]) {
        await page.goto(`/admin/products/${id}`);
        if (width < 1024) await form.locator('summary').filter({ hasText: 'Статусы' }).click();
        await form.locator('[name=is_active]').setChecked(active);
        const saved = page.waitForResponse(response => response.request().method() === 'PATCH' &&
          new URL(response.url()).pathname === `/api/admin/products/${id}/availability`);
        await form.locator('button[type=submit]').first().click();
        expect((await saved).status()).toBe(200);
        await expect(form.locator('[name=is_active]')).toBeEnabled();
        await expect(form.locator('[name=is_active]')).toBeChecked({ checked: active });
        await check(active ? 'reactivated' : 'deactivated', active ? 1 : 0, active ? 1 : 0, active);
      }
      await page.goto(`/admin/products/${id}`);
      const removed = page.waitForResponse(response => response.request().method() === 'DELETE' && new URL(response.url()).pathname === `/api/admin/products/${id}`);
      await page.locator('main').getByRole('button', { name: 'Удалить', exact: true }).click();
      await page.getByRole('dialog', { name: 'Удалить товар?' }).getByRole('button', { name: 'Удалить' }).click();
      expect((await removed).status()).toBe(200);
      await expect(page).toHaveURL(/\/admin\/products$/);
      await page.waitForLoadState('networkidle');
      await check('deleted', 0, 0, false);
      id = undefined;
    } finally {
      if (id !== undefined) expect((await page.request.delete(`/api/admin/products/${id}`, { headers })).status()).toBe(200);
    }
  }
  expect(consoleErrors.errors).toEqual([]);
});
