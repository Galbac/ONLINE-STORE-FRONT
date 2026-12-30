import { openAdminSection } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block', timezoneId: 'Asia/Yekaterinburg' });

for (const [valueType, value] of [['fixed_price', '600.00'], ['fixed_amount', '60.00'], ['percent', '25.00']] as const) {
  test(`discount editing preserves ${valueType} and its value on every viewport`, async ({ page, context, baseURL, consoleErrors }) => {
    test.setTimeout(90000);
    const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
    expect(auth.status()).toBe(200);
    const token = (await auth.json()).access_token;
    const headers = { Authorization: `Bearer ${token}` };
    await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
    await context.addInitScript(token => {
      sessionStorage.setItem('admin_access_token', token);
      localStorage.setItem('pobeda_cookie_consent', 'accepted');
    }, token);
    const stamp = `${Date.now()}-${valueType}`;
    let categoryId: number | undefined, productId: number | undefined, discountId: number | undefined;
    let releaseRefresh: () => void = () => {};
    let refreshGate = Promise.resolve();
    await context.route('**/api/admin/discounts/**', async route => {
      if (route.request().method() === 'GET') await refreshGate;
      await route.continue();
    });
    try {
      const category = await page.request.post('/api/admin/categories', { headers, data: { name: `Discount type ${stamp}`, slug: `discount-type-${stamp}` } });
      expect(category.status()).toBe(201);
      categoryId = (await category.json()).id;
      const product = await page.request.post('/api/admin/products', { headers, data: {
        name: `Discount type ${stamp}`, slug: `discount-type-product-${stamp}`, category_id: categoryId,
        price: '1000', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1,
        stock_quantity: 10, low_stock_threshold: 0,
      } });
      expect(product.status()).toBe(201);
      productId = (await product.json()).id;
      const created = await page.request.post('/api/admin/discounts', { headers, data: {
        name: `Discount type ${stamp}`, type: 'product', product_ids: [productId],
        discount_type: valueType, discount_value: value, is_active: false, starts_at: '2025-12-31T21:15:33Z',
      } });
      expect(created.status()).toBe(201);
      discountId = (await created.json()).id;
      const path = `/api/admin/discounts/${discountId}`;
      for (const width of [390, 768, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.goto(`/admin/discounts/${discountId}`);
        const form = page.locator('form:visible').filter({ has: page.locator('select[name=discount_type]') });
        await expect(form.locator('[name=starts_at]')).toHaveValue('2026-01-01T00:15');
        await expect(form.locator('[name=discount_type]')).toHaveValue(valueType);
        const amount = form.locator('[name=discount_value]');
        await expect(amount).toHaveValue(value);
        await amount.fill('1,234');
        expect(await amount.evaluate((input: HTMLInputElement) => input.checkValidity())).toBe(false);
        await amount.fill(value.replace('.', ','));
        await expect(amount).toHaveValue(value);
        await expect(form.locator('[name=is_active]')).toHaveValue('false');
        const renamed = `Discount type ${stamp} ${width}`;
        const originalName = await form.locator('[name=name]').inputValue();
        await form.locator('[name=name]').fill(renamed);
        refreshGate = new Promise<void>(resolve => { releaseRefresh = resolve; });
        await openAdminSection(page, 'Статус');
        const refreshed = page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === 'GET');
        const activated = page.waitForResponse(r => new URL(r.url()).pathname === path + '/activate');
        await page.getByRole('button', { name: 'Активировать', exact: true }).click();
        expect((await activated).status()).toBe(200);
        await expect(form.locator('[name=is_active]')).toHaveValue('true');
        releaseRefresh();
        refreshGate = Promise.resolve();
        expect(await (await refreshed).finished()).toBeNull();
        await expect(form.locator('[name=name]')).toHaveValue(renamed);
        const save = form.getByRole('button', { name: 'Сохранить', exact: true });
        await expect(save).toBeEnabled();
        await form.locator('[name=name]').fill(originalName);
        await expect(save).toBeDisabled();
        await form.locator('[name=name]').fill(renamed);
        await expect(save).toBeEnabled();
        const response = page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === 'PATCH');
        const navigation = page.waitForEvent('framenavigated', frame => frame === page.mainFrame() && new URL(frame.url()).pathname === `/admin/discounts/${discountId}`);
        await save.click();
        const saved = await response;
        expect(saved.status()).toBe(200);
        expect(saved.request().postDataJSON()).toMatchObject({ discount_type: valueType, discount_value: value, is_active: true, name: renamed });
        expect(saved.request().postDataJSON()).not.toHaveProperty('type');
        await navigation;
        await page.waitForLoadState('networkidle');
        await expect(form.locator('[name=discount_type]')).toHaveValue(valueType);
        const detail = await page.request.get(path, { headers });
        expect(detail.status()).toBe(200);
        expect(await detail.json()).toMatchObject({ discount_type: valueType, discount_value: value, name: renamed, is_active: true, products: [expect.objectContaining({ id: productId })] });
        const snapshot = await (await page.request.get(path, { headers })).json();
        expect(new Date(snapshot.starts_at).toISOString()).toBe('2025-12-31T21:15:33.000Z');
        await openAdminSection(page, 'Статус');
        const deactivated = page.waitForResponse(r => new URL(r.url()).pathname === path + '/deactivate');
        refreshGate = new Promise<void>(resolve => { releaseRefresh = resolve; });
        const refreshedAfterDeactivate = page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === 'GET');
        await page.getByRole('button', { name: 'Деактивировать', exact: true }).click();
        expect((await deactivated).status()).toBe(200);
        await expect(form.locator('[name=is_active]')).toHaveValue('false');
        releaseRefresh();
        refreshGate = Promise.resolve();
        expect(await (await refreshedAfterDeactivate).finished()).toBeNull();
        expect(await (await page.request.get(path, { headers })).json()).toMatchObject({ is_active: false, discount_type: valueType, discount_value: value });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      }
      expect(consoleErrors.errors).toEqual([]);
    } finally {
      releaseRefresh();
      if (discountId !== undefined) expect((await page.request.delete(`/api/admin/discounts/${discountId}`, { headers })).status()).toBe(200);
      if (productId !== undefined) expect((await page.request.delete(`/api/admin/products/${productId}`, { headers })).status()).toBe(200);
      if (categoryId !== undefined) expect((await page.request.delete(`/api/admin/categories/${categoryId}`, { headers })).status()).toBe(200);
    }
  });
}
