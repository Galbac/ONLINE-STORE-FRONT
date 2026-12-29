import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const operation of ['login', 'checkout'] as const) {
  test(`${operation} preserves a full phone when filling an empty field and inserting after focus`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
    const login = operation === 'checkout' ? await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } }) : null;
    if (login) expect(login.status()).toBe(200);
    const auth = login ? await login.json() as { access_token: string; refresh_token: string } : null;
    const stores = await page.request.get('/api/delivery/pickup-points');
    expect(stores.status()).toBe(200);
    const store = (await stores.json()).items[0] as { id: number };
    await context.addCookies([{ name: 'current_store_id', value: String(store.id), url: new URL(baseURL!).origin }]);
    if (auth) await context.addCookies([{ name: 'access_token', value: auth.access_token, url: new URL(baseURL!).origin }]);
    await context.addInitScript(({ store, token }) => {
      localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
      if (token) localStorage.setItem('access_token', token);
    }, { store, token: auth?.access_token });
    await context.addInitScript(() => {
      localStorage.setItem('pobeda_cookie_consent', 'accepted');
      localStorage.setItem('pwa_dismissed', String(Date.now()));
      localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
    });
    let addedId: number | undefined;
    const headers = { Authorization: 'Bearer ' + auth?.access_token, 'X-Store-Id': String(store.id) };
    try {
      if (auth) {
        const current = await page.request.get('/api/cart', { headers });
        expect(current.status()).toBe(200);
        const items = (await current.json()).items as { product_id: number; is_available: boolean }[];
        if (!items.some(item => item.is_available)) {
          const products = await page.request.get('/api/products?store_id=' + store.id + '&limit=100');
          expect(products.status()).toBe(200);
          const product = (await products.json()).items.find((p: { id: number; is_available: boolean; product_type: string }) =>
            p.is_available && p.product_type === 'piece' && !items.some(i => i.product_id === p.id));
          expect(product).toBeTruthy();
          const added = await page.request.post('/api/cart/items', { headers, data: { product_id: product.id, quantity: product.min_quantity ?? 1 } });
          expect(added.status()).toBe(201);
          const row = (await added.json()).cart.items.find((i: { product_id: number }) => i.product_id === product.id);
          addedId = row.id;
          expect(row.is_available).toBe(true);
        }
      }
      for (const width of [390, 768, 1440]) {
        await page.goto(operation === 'login' ? '/login?mode=form' : '/checkout');
        await page.setViewportSize({ width, height: 1000 });
        const phone = page.locator('main:visible input[type=tel]');
        const adjacentField = operation === 'login'
          ? page.locator('main:visible input[type=password]')
          : page.locator('main:visible').getByRole('textbox', { name: /^Имя/ });
        await expect(phone).toBeVisible();
        await phone.fill('');
        await adjacentField.fill('Phone preservation audit');
        await phone.fill('+79948001234');
        await expect(phone).toHaveValue('+7 (994) 800-12-34');
        await phone.fill('');
        await adjacentField.focus();
        await phone.focus();
        // insertText exercises native text insertion, without mocking the field or API.
        await page.keyboard.insertText('+79948005678');
        await expect(phone).toHaveValue('+7 (994) 800-56-78');
        await phone.fill('89948004321');
        await expect(phone).toHaveValue('+7 (994) 800-43-21');
        await phone.fill('9948004321');
        await expect(phone).toHaveValue('+7 (994) 800-43-21');
        await page.screenshot({ path: testInfo.outputPath(operation+'-phone-'+width+'.png'), fullPage: true });
        await page.waitForLoadState('networkidle');
      }
      expect(consoleErrors.errors).toEqual([]);
    } finally {
      if (addedId) expect((await context.request.delete('/api/cart/items/' + addedId, { headers })).status()).toBe(200);
      await page.close();
      if (auth) expect((await context.request.post('/api/auth/logout', { headers: { Authorization: `Bearer ${auth.access_token}` }, data: { refresh_token: auth.refresh_token } })).status()).toBe(200);
    }
  });
}
