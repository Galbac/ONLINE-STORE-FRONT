import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('checkout removes an invalid promo explicitly, handles removal failure and preserves the form and new total', async ({ page, regularPriceCategoryId, context, baseURL, browserName, consoleErrors }) => {
  test.setTimeout(150000);
  const login = async (phone: string) => {
    const response = await page.request.post('/api/auth/login', { data: { login: phone, password: 'StrongPassword123' } });
    expect(response.status()).toBe(200);
    return (await response.json()).access_token as string;
  };
  const adminHeaders = { Authorization: `Bearer ${await login('+79990000001')}` };
  const token = await login('+79990000003'), userHeaders = { Authorization: `Bearer ${token}` };
  const stores = await (await page.request.get('/api/delivery/pickup-points')).json();
  const store = stores.items.find((item: { is_warehouse?: boolean }) => !item.is_warehouse) ?? stores.items[0];
  const stamp = Date.now();
  const created = await page.request.post('/api/admin/products', { headers: adminHeaders, data: {
    name: `Invalid promo checkout ${stamp}`, slug: `invalid-promo-checkout-${stamp}`, category_id: regularPriceCategoryId,
    price: '5000', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 10, low_stock_threshold: 0,
  } });
  expect(created.status()).toBe(201);
  const product = await created.json(), cartPath = `/api/cart?store_id=${store.id}`;
  const ownedPromos = new Set<number>();
  let releaseRemoval: () => void = () => {};
  let removalGate = Promise.resolve();
  let failRemoval = false, orderAttempts = 0, removalAttempts = 0, legacy = false, expiredOnEntry = false;
  const bodies: Array<Record<string, unknown>> = [];
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }, { name: 'current_store_id', value: String(store.id), url: new URL(baseURL!).origin }]);
  await context.addInitScript(({ token, store }) => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, { token, store });
  await page.route('**/api/orders*', route => {
    if (route.request().method() !== 'POST' || new URL(route.request().url()).pathname !== '/api/orders') return route.continue();
    bodies.push(route.request().postDataJSON());
    orderAttempts++;
    return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify(orderAttempts === 1 && !expiredOnEntry
      ? { detail: 'Промокод больше недействителен', ...(legacy ? {} : { code: 'PROMO_CODE_INVALID' }) }
      : { detail: 'Контрольный запрос после восстановления' }) });
  });
  await page.route('**/api/cart/promo-code*', async route => {
    if (route.request().method() !== 'DELETE') return route.continue();
    removalAttempts++;
    if (failRemoval) {
      await removalGate;
      return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Не удалось обновить корзину. Повторите удаление.' }) });
    }
    return route.continue();
  });
  try {
    expect((await page.request.patch(`/api/admin/products/${product.id}/stores/${store.id}`, { headers: adminHeaders, data: { stock_quantity: 10, price: '5000' } })).status()).toBe(200);
    expect((await (await page.request.get(cartPath, { headers: userHeaders })).json()).items).toHaveLength(0);
    for (const width of [390, 768, 1440, 414]) {
      expiredOnEntry = width === 414;
      await page.setViewportSize({ width, height: 1000 });
      orderAttempts = 0; removalAttempts = 0; bodies.length = 0; legacy = width === 768;
      expect((await page.request.post(`/api/cart/items?store_id=${store.id}`, { headers: userHeaders, data: { product_id: product.id, quantity: 1 } })).status()).toBe(201);
      const createdPromo = await page.request.post('/api/admin/promo-codes', { headers: adminHeaders, data: {
        code: `RECOVER${stamp}${width}`, name: `Checkout recovery ${width}`, discount_type: 'fixed_amount', discount_value: '100', is_active: true,
      } });
      expect(createdPromo.status()).toBe(201);
      const promo = await createdPromo.json(); ownedPromos.add(promo.id);
      expect((await page.request.post(`/api/cart/apply-promo-code?store_id=${store.id}`, { headers: userHeaders, data: { code: promo.code } })).status()).toBe(200);
      const removeAdminPromo = async () => {
        expect((await page.request.delete(`/api/admin/promo-codes/${promo.id}`, { headers: adminHeaders })).status()).toBe(200);
        ownedPromos.delete(promo.id);
      };
      if (expiredOnEntry) {
        await removeAdminPromo();
        await page.goto('/cart');
        for (const cartWidth of [414, 1440]) {
          await page.setViewportSize({ width: cartWidth, height: 850 });
          const prompt = page.getByRole('button', { name: 'Проверить промокод' });
          await expect(prompt).toBeVisible();
          await expect(page.getByRole('link', { name: /Перейти к оформлению/ })).toHaveCount(0);
          await prompt.click();
          const remove = page.getByRole('button', { name: 'Удалить недействительный промокод' });
          await expect(remove).toBeFocused();
          await expect(remove).toBeInViewport();
          expect(removalAttempts).toBe(0);
        }
        await page.setViewportSize({ width, height: 1000 });
      }
      await page.goto('/checkout');
      await page.getByRole('button', { name: /^Самовывоз/ }).click();
      await page.getByRole('textbox', { name: 'Имя', exact: true }).press('ControlOrMeta+A');
      await page.getByRole('textbox', { name: 'Имя', exact: true }).pressSequentially(`Сохранённое имя ${width}`);
      await expect(page.getByRole('textbox', { name: 'Имя', exact: true })).toHaveValue(`Сохранённое имя ${width}`);
      await page.getByRole('button', { name: /^При получении/ }).click();
      await expect(page.getByRole('textbox', { name: 'Имя', exact: true })).toHaveValue(`Сохранённое имя ${width}`);
      await page.getByRole('button', { name: 'Следующий месяц', exact: true }).click();
      await page.getByRole('button', { name: '1', exact: true }).click();
      await page.locator('button:not([disabled])').filter({ hasText: /\d{2}:\d{2}\s*[–-]\s*\d{2}:\d{2}/ }).first().click();
      if (!expiredOnEntry) await removeAdminPromo();
      const summary = page.locator('#checkout-step-6');
      const feedback = summary.getByRole('alert');
      if (expiredOnEntry) {
        await expect(summary.getByRole('button', { name: 'Удалите недействительный промокод' })).toBeDisabled();
        await expect(feedback).toContainText('Промокод больше не действует. Итог пересчитан без него.');
        expect(orderAttempts).toBe(0);
      } else {
        await summary.getByRole('button', { name: 'Создать заказ', exact: true }).click();
        await expect(feedback).toContainText('Промокод больше недействителен');
        await expect(feedback).toBeInViewport();
        expect(orderAttempts).toBe(1);
        expect(bodies[0]!.customer_name).toBe(`Сохранённое имя ${width}`);
        expect(Number(bodies[0]!.expected_cart_total)).toBe(4900);
      }
      const originalRequest = bodies[0];
      const remove = summary.getByRole('button', { name: 'Удалить недействительный промокод', exact: true });
      removalGate = new Promise<void>(resolve => { releaseRemoval = resolve; });
      failRemoval = true;
      await remove.click();
      await expect(remove).toBeDisabled();
      expect(removalAttempts).toBe(1);
      releaseRemoval();
      await expect(feedback).toContainText('Повторите удаление');
      await expect(remove).toBeEnabled();
      failRemoval = false;
      const removed = page.waitForResponse(r => new URL(r.url()).pathname === '/api/cart/promo-code' && r.request().method() === 'DELETE');
      await remove.click();
      expect((await removed).status()).toBe(200);
      const notice = summary.getByRole('status').filter({ hasText: 'Промокод удалён.' });
      await expect(notice).toBeVisible();
      await expect(notice).toBeInViewport();
      await expect(page.getByRole('textbox', { name: 'Имя', exact: true })).toHaveValue(`Сохранённое имя ${width}`);
      const cart = await (await page.request.get(cartPath, { headers: userHeaders })).json();
      expect(cart.promo_code).toBeNull();
      expect(Number(cart.final_price)).toBe(5000);
      expect(removalAttempts).toBe(2);
      const submit = summary.getByRole('button', { name: 'Создать заказ', exact: true });
      await expect(submit).toBeEnabled();
      await expect(notice).toBeFocused();
      const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
      if (width === 390) {
        const matchesCart = (url: URL) => url.pathname === '/api/cart';
        let resume!: () => void;
        const gate = new Promise<void>(resolve => { resume = resolve; });
        await page.route(matchesCart, async route => { await gate; await route.continue(); });
        try {
          const request = page.waitForRequest(req => matchesCart(new URL(req.url())));
          await page.evaluate(() => window.dispatchEvent(new Event('focus')));
          await request;
          await expect(submit).toBeDisabled();
          await page.keyboard.press(tab);
          await expect(submit).toBeFocused();
          const prior = orderAttempts;
          await page.keyboard.press('Enter');
          expect(orderAttempts).toBe(prior);
          await expect(notice).toBeVisible();
        } finally {
          resume();
          await page.unroute(matchesCart);
        }
      } else {
        await page.keyboard.press(tab);
      }
      await expect(submit).toBeEnabled();
      await expect(submit).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(summary.getByRole('alert')).toContainText('Контрольный запрос после восстановления');
      expect(orderAttempts).toBe(expiredOnEntry ? 1 : 2);
      const retry = bodies.at(-1)!;
      expect(Number(retry.expected_cart_total)).toBe(5000);
      expect(retry.customer_name).toBe(`Сохранённое имя ${width}`);
      if (originalRequest) {
        for (const field of ['customer_name', 'customer_phone', 'delivery_type', 'pickup_point_id', 'delivery_date', 'delivery_time_slot_id', 'payment_method']) expect(retry[field]).toEqual(originalRequest[field]);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await page.waitForLoadState('networkidle');
      expect((await page.request.delete(cartPath, { headers: userHeaders })).status()).toBe(200);
    }
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    releaseRemoval();
    const cart = await (await page.request.get(cartPath, { headers: userHeaders })).json();
    for (const item of cart.items) expect(item.product_id).toBe(product.id);
    expect((await page.request.delete(cartPath, { headers: userHeaders })).status()).toBe(200);
    for (const id of ownedPromos) expect((await page.request.delete(`/api/admin/promo-codes/${id}`, { headers: adminHeaders })).status()).toBe(200);
    expect((await page.request.delete(`/api/admin/products/${product.id}`, { headers: adminHeaders })).status()).toBe(200);
  }
});
