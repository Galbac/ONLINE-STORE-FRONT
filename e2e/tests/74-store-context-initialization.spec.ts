import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

interface Store { id: number; name: string; [key: string]: unknown }
interface Product { name: string; slug: string; price: string }

for (const mode of ['default', 'cookie-only', 'local-only', 'stale-name', 'stale-response', 'delayed'] as const) {
  test(`store initialization reconciles ${mode} with the rendered catalog and current API prices`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
    const response = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
    expect(response.status()).toBe(200);
    const auth = await response.json() as { access_token: string; refresh_token: string };
    try {
      const storesResponse = await page.request.get('/api/delivery/pickup-points?only_active=true');
      expect(storesResponse.status()).toBe(200);
      const stores = (await storesResponse.json()).items as Store[];
      expect(stores.length).toBeGreaterThanOrEqual(2);
      const selected = stores[mode === 'default' ? 0 : 1]!;
      const origin = new URL(baseURL!).origin;
      await context.addCookies([{ name: 'access_token', value: auth.access_token, url: origin }]);
      if (mode === 'cookie-only' || mode === 'stale-name') await context.addCookies([{ name: 'current_store_id', value: String(selected.id), url: origin }]);
      await context.addInitScript(({ token, mode, selected }) => {
        localStorage.setItem('access_token', token);
        localStorage.setItem('pobeda_cookie_consent', 'accepted');
        localStorage.setItem('pwa_dismissed', String(Date.now()));
        localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
        if (mode !== 'default' && mode !== 'cookie-only') localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: { ...selected, ...(mode === 'stale-name' ? { name: 'Outdated saved store name' } : {}) } }, version: 0 }));
      }, { token: auth.access_token, mode, selected });
      const refreshes: string[] = [];
      let release: (() => void) | undefined;
      if (mode === 'delayed') {
        const gate = new Promise<void>(resolve => { release = resolve; });
        await page.route(origin + '/catalog?*', async route => {
          const headers = route.request().headers();
          if (headers.rsc === '1' && headers['next-router-prefetch'] !== '1') await gate;
          await route.continue();
        });
      }
      if (mode === 'stale-response') {
        let servedOldStore = false;
        await page.route(origin + '/catalog?*', async route => {
          const request = route.request();
          const headers = await request.allHeaders();
          if (servedOldStore || headers.rsc !== '1' || headers['next-router-prefetch'] === '1') {
            await route.continue();
            return;
          }
          servedOldStore = true;
          // Deliver one valid page for the previous store after the cookie has changed.
          const response = await route.fetch({
            headers: { ...headers, cookie: 'access_token=' + auth.access_token + '; current_store_id=' + stores[0]!.id },
          });
          await route.fulfill({ response });
        });
      }
      page.on('request', request => {
        if (new URL(request.url()).pathname === '/catalog' && request.headers().rsc === '1' && request.headers()['next-router-prefetch'] !== '1') refreshes.push(request.url());
      });
      await page.goto('/catalog?sort=name_asc');
      const trigger = page.locator('header button[aria-busy]:visible');
      if (mode === 'delayed') {
        try {
          await expect(trigger).toContainText('Обновляем магазин…');
          await expect(trigger).toBeDisabled();
          expect(refreshes).toHaveLength(1);
        } finally {
          release?.();
        }
      }
      await expect(trigger).toContainText(selected.name);
      await expect.poll(async () => (await context.cookies()).find(cookie => cookie.name === 'current_store_id')?.value).toBe(String(selected.id));
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('grocery_selected_store_branch') || '{}').state?.selectedStore?.name)).toBe(selected.name);
      await page.waitForLoadState('networkidle');
      const productsResponse = await page.request.get(`/api/products?page=1&limit=24&sort=name_asc&in_stock=true&store_id=${selected.id}`);
      expect(productsResponse.status()).toBe(200);
      const products = (await productsResponse.json()).items as Product[];
      for (const product of products.slice(0, 3)) {
        const card = page.locator('main article').filter({ has: page.locator(`a[href="/product/${product.slug}"]`) });
        await expect(card).toContainText(product.name);
        const price = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 2, style: 'currency', currency: 'RUB' }).format(Number(product.price));
        await expect(card.getByText(price, { exact: true }).first()).toBeVisible();
      }
      if (!products.length) await expect(page.getByRole('heading', { name: 'Товары не найдены', exact: true })).toBeVisible();
      await expect(trigger).toHaveAttribute('aria-busy', 'false');
      await expect(trigger).toContainText(selected.name);
      const expectedRefreshes = mode === 'stale-response' ? 2 : ['local-only', 'delayed'].includes(mode) ? 1 : 0;
      expect(refreshes).toHaveLength(expectedRefreshes);
      await page.screenshot({ path: testInfo.outputPath('store-'+mode+'.png'), fullPage: true });
      expect(consoleErrors.errors).toEqual([]);
    } finally {
      await page.close();
      expect((await context.request.post('/api/auth/logout', { headers: { Authorization: `Bearer ${auth.access_token}` }, data: { refresh_token: auth.refresh_token } })).status()).toBe(200);
    }
  });
}
