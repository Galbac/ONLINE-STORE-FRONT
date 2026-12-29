import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const scenario of [
  { name: 'half kopeck prices agree with the API', price: '1.15', min: '0.1' },
  { name: 'gram quantities survive updates, errors and reloads', price: '10', min: '1.005' },
]) {
  test(scenario.name, async ({ page, regularPriceCategoryId, context, baseURL, consoleErrors }, testInfo) => {
    const login = async (phone: string) => {
      const response = await page.request.post('/api/auth/login', { data: { login: phone, password: 'StrongPassword123' } });
      expect(response.status()).toBe(200);
      return (await response.json()).access_token as string;
    };
    const adminHeaders = { Authorization: `Bearer ${await login('+79990000001')}` };
    const token = await login('+79990000003');
    const userHeaders = { Authorization: `Bearer ${token}` };
    const store = (await (await page.request.get('/api/delivery/pickup-points')).json()).items[0];
    const suffix = `${Date.now()}-${testInfo.testId.replace(/\W/g, '').slice(-8)}`;
    const created = await page.request.post('/api/admin/products', { headers: adminHeaders, data: {
      name: `Weighted regression ${suffix}`, slug: `weighted-regression-${suffix}`, category_id: regularPriceCategoryId,
      price: scenario.price, unit: 'кг', product_type: 'weight', quantity_step: '0.1', min_quantity: scenario.min,
      stock_quantity: 10, low_stock_threshold: 0,
    } });
    expect(created.status()).toBe(201);
    const product = await created.json();
    const cartPath = `/api/cart?store_id=${store.id}`;
    let promoId: number | undefined;
    let orderId: number | undefined;
    let orderCancelled = false;
    try {
      expect((await page.request.patch(`/api/admin/products/${product.id}/stores/${store.id}`, {
        headers: adminHeaders, data: { stock_quantity: 10, price: scenario.price },
      })).status()).toBe(200);
      await page.request.delete(cartPath, { headers: userHeaders });
      const origin = new URL(baseURL ?? 'http://localhost:3000').origin;
      await context.addCookies([{ name: 'access_token', value: token, url: origin }, { name: 'current_store_id', value: String(store.id), url: origin }]);
      await context.addInitScript(({ token, store }) => {
        localStorage.setItem('access_token', token);
        localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
        localStorage.setItem('pobeda_cookie_consent', 'accepted');
        localStorage.setItem('pwa_dismissed', String(Date.now()));
      }, { token, store });
      await page.goto(`/product/${product.slug}`);
      const add = page.getByRole('button', { name: /^В корзину •/ });
      if (scenario.min === '0.1') await expect(add).toHaveText(/В корзину • 0,12\s*₽/);
      const added = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/cart/items');
      await add.click();
      const response = await added;
      expect(response.status()).toBe(201);
      const cart = (await response.json()).cart;
      expect(Number(cart.items[0].quantity)).toBe(Number(scenario.min));
      expect(Number(cart.items[0].final_price)).toBe(scenario.min === '0.1' ? 0.12 : 10.05);
      if (scenario.min === '1.005') {
        const promo = await page.request.post('/api/admin/promo-codes', { headers: adminHeaders, data: {
          code: `GRAM${Date.now()}`, name: 'Weighted cart regression', discount_type: 'percent', discount_value: '20',
        } });
        expect(promo.status()).toBe(201);
        const data = await promo.json();
        promoId = data.id;
        expect((await page.request.post(`/api/cart/apply-promo-code?store_id=${store.id}`, {
          headers: userHeaders, data: { code: data.code },
        })).status()).toBe(200);
      }
      await page.goto('/cart');
      const row = page.locator('article').filter({ has: page.getByRole('link', { name: product.name, exact: true }) }).first();
      await expect(row).toBeVisible();
      await expect(row.getByRole('textbox', { name: `Количество — ${product.name}`, exact: true })).toHaveValue(scenario.min.replace('.', ','));
      if (scenario.min === '1.005') {
        let reject = true;
        await page.route('**/api/cart/items/*', route => route.request().method() === 'PATCH' && reject
          ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Количество временно не обновляется' }) })
          : route.continue());
        const plus = row.getByRole('button', { name: `Увеличить количество ${product.name}`, exact: true });
        await plus.click();
        await expect(page.getByText('Количество временно не обновляется', { exact: true }).first()).toBeVisible();
        await expect(row.getByRole('textbox', { name: `Количество — ${product.name}`, exact: true })).toHaveValue('1,005');
        reject = false;
        let release: () => void = () => {};
        const gate = new Promise<void>(resolve => { release = resolve; });
        await page.unroute('**/api/cart/items/*');
        await page.route('**/api/cart/items/*', async route => {
          if (route.request().method() === 'PATCH') await gate;
          await route.continue();
        });
        await page.route('**/api/cart/summary*', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Summary unavailable' }) }));
        const total = page.getByText('Итого за товары', { exact: true }).locator('..').locator('[aria-live="polite"]');
        const updated = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname.startsWith('/api/cart/items/'));
        let update;
        try {
          await plus.click();
          await expect(plus).toBeDisabled();
          await expect(total).toHaveText(/8,04\s*₽/);
        } finally {
          release();
          update = await updated;
        }
        expect(update.request().postDataJSON().quantity).toBe(1.105);
        expect(update.status()).toBe(200);
        expect(Number((await update.json()).cart.items[0].quantity)).toBe(1.105);
        await expect(row.getByRole('textbox', { name: `Количество — ${product.name}`, exact: true })).toHaveValue('1,105');
        await expect(row.locator('p[aria-live="polite"]')).toHaveText(/11,05\s*₽/);
        await expect(total).toHaveText(/8,84\s*₽/);
        await page.unroute('**/api/cart/summary*');
        await page.reload();
        await expect(row.getByRole('textbox', { name: `Количество — ${product.name}`, exact: true })).toHaveValue('1,105');
      } else {
        await expect(row.locator('p[aria-live="polite"]')).toHaveText(/0,12\s*₽/);
      }
      const persisted = await (await page.request.get(cartPath, { headers: userHeaders })).json();
      expect(Number(persisted.items[0].quantity)).toBe(scenario.min === '0.1' ? 0.1 : 1.105);
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await page.screenshot({ path: testInfo.outputPath('weighted-cart.png'), fullPage: true });
      if (scenario.min === '0.1') {
        const promo = await page.request.post('/api/admin/promo-codes', { headers: adminHeaders, data: {
          code: `MIN${Date.now()}`, name: 'Проверка порога промокода', discount_type: 'percent',
          discount_value: '10', min_order_amount: '0.23',
        } });
        expect(promo.status()).toBe(201);
        const data = await promo.json();
        promoId = data.id;
        const code = page.getByRole('textbox', { name: 'Код промокода' });
        const apply = page.getByRole('button', { name: 'Применить', exact: true });
        await code.fill(data.code);
        const submit = () => page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/cart/apply-promo-code');
        const denied = submit();
        await apply.click();
        expect((await denied).status()).toBe(400);
        const reason = page.getByText('Промокод действует от 0,23 ₽. Добавьте товаров ещё на 0,11 ₽.', { exact: true });
        await expect(reason).toBeVisible();
        await row.getByRole('button', { name: `Увеличить количество ${product.name}`, exact: true }).click();
        await expect(reason).toHaveCount(0);
        await expect(code).toHaveValue(data.code);
        const accepted = submit();
        await apply.click();
        expect((await accepted).status()).toBe(200);
        await expect(page.getByRole('button', { name: 'Удалить применённый промокод' })).toBeVisible();
      }
      if (scenario.min === '1.005') {
        await page.request.delete(cartPath, { headers: userHeaders });
        expect((await page.request.patch(`/api/admin/products/${product.id}/stores/${store.id}`, {
          headers: adminHeaders, data: { price: '5000' },
        })).status()).toBe(200);
        expect((await page.request.post(`/api/cart/items?store_id=${store.id}`, {
          headers: userHeaders, data: { product_id: product.id, quantity: '1.005' },
        })).status()).toBe(201);
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        const order = await page.request.post(`/api/orders?store_id=${store.id}`, { headers: userHeaders, data: {
          delivery_type: 'pickup', pickup_point_id: store.id, payment_method: 'on_delivery',
          customer_name: 'Weighted regression', customer_phone: '+79990000003',
          delivery_date: tomorrow.toISOString().slice(0, 10),
        } });
        expect(order.status()).toBe(201);
        orderId = (await order.json()).id;
        expect((await page.request.post(`/api/admin/orders/${orderId}/cancel`, {
          headers: adminHeaders, data: { reason: 'Isolated weighted regression cleanup' },
        })).status()).toBe(200);
        orderCancelled = true;
        await page.goto(`/profile/orders/${orderId}`);
        const repeated = page.waitForResponse(response => new URL(response.url()).pathname === `/api/orders/${orderId}/repeat`);
        await page.getByRole('button', { name: 'Повторить заказ', exact: true }).click();
        expect((await repeated).status()).toBe(200);
        await expect(page.getByText('Товары из заказа добавлены в корзину', { exact: true })).toBeVisible();
        await expect(page.locator('header a[href="/cart"]').first()).toHaveAttribute('aria-label', /^Корзина на 5\s*025\s*₽, позиций — 1$/);
        const afterRepeat = await (await page.request.get(cartPath, { headers: userHeaders })).json();
        expect(Number(afterRepeat.items[0].quantity)).toBe(1.005);
        await page.goto('/cart');
        await expect(row.getByRole('textbox', { name: `Количество — ${product.name}`, exact: true })).toHaveValue('1,005');
        await page.reload();
        await expect(row.getByRole('textbox', { name: `Количество — ${product.name}`, exact: true })).toHaveValue('1,005');
        await page.unroute('**/api/cart/items/*');
        let rejectDelete = true;
        await page.route('**/api/cart/items/*', route => route.request().method() === 'DELETE' && rejectDelete
          ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Удаление временно недоступно' }) })
          : route.continue());
        const remove = row.getByRole('button', { name: `Удалить ${product.name} из корзины`, exact: true });
        await remove.click();
        await expect(page.getByText('Удаление временно недоступно', { exact: true }).first()).toBeVisible();
        await expect(row.getByRole('textbox', { name: `Количество — ${product.name}`, exact: true })).toHaveValue('1,005');
        rejectDelete = false;
        await page.route('**/api/cart/summary*', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Summary unavailable' }) }));
        const removed = page.waitForResponse(response => response.request().method() === 'DELETE' && new URL(response.url()).pathname.startsWith('/api/cart/items/'));
        await remove.click();
        expect((await removed).status()).toBe(200);
        await expect(page.getByRole('heading', { name: 'В вашей корзине пока пусто', exact: true })).toBeVisible();
        const empty = await (await page.request.get(cartPath, { headers: userHeaders })).json();
        expect(empty.items).toEqual([]);
      }
      expect(consoleErrors.errors).toEqual([]);
    } finally {
      if (orderId !== undefined && !orderCancelled) await page.request.post(`/api/admin/orders/${orderId}/cancel`, {
        headers: adminHeaders, data: { reason: 'Isolated weighted regression cleanup' },
      });
      await page.request.delete(cartPath, { headers: userHeaders });
      if (promoId !== undefined) await page.request.delete(`/api/admin/promo-codes/${promoId}`, { headers: adminHeaders });
      await page.request.delete(`/api/admin/products/${product.id}`, { headers: adminHeaders });
    }
  });
}
