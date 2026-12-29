import { openAdminSection } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const operation of ['create', 'update'] as const) {
  test(`product ${operation} preserves a rejected category draft and recovers into matching client data`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
    test.setTimeout(120_000);
    const adminResponse = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
    const customerResponse = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
    expect(adminResponse.status()).toBe(200);expect(customerResponse.status()).toBe(200);
    const admin = await adminResponse.json() as { access_token: string; refresh_token: string };
    const customer = await customerResponse.json() as { access_token: string; refresh_token: string };
    const headers = { Authorization: `Bearer ${admin.access_token}` };
    const store = (await (await page.request.get('/api/delivery/pickup-points?only_active=true')).json()).items[0] as { id: number };
    const origin = new URL(baseURL!).origin;
    await context.addCookies([{ name: 'admin_access_token', value: admin.access_token, url: origin }, { name: 'access_token', value: customer.access_token, url: origin }, { name: 'current_store_id', value: String(store.id), url: origin }]);
    await context.addInitScript(({ adminToken, customerToken, store, appOrigin }) => {
      if (location.origin !== appOrigin) return;
      sessionStorage.setItem('admin_access_token', adminToken);localStorage.setItem('access_token', customerToken);
      localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
      localStorage.setItem('pobeda_cookie_consent', 'accepted');localStorage.setItem('pwa_dismissed', String(Date.now()));localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
    }, { adminToken: admin.access_token, customerToken: customer.access_token, store, appOrigin: origin });
    try {
      for (const width of [390, 768, 1440]) {
        const suffix = Date.now();const slug = `membership-ui-${operation}-${suffix}`;
        const name = `Membership ${operation} ${suffix} draft`;
        const categoryIds: number[] = [];let productId: number | undefined;
        const category = async (kind: string) => {
          const response = await page.request.post('/api/admin/categories', { headers, data: { name: `Membership ${kind} ${suffix}`, slug: slug+'-'+kind } });
          expect(response.status()).toBe(201);const value = await response.json() as { id: number; name: string };categoryIds.push(value.id);return value;
        };
        try {
          const stale = await category('stale'),target = await category('target');
          const original = operation === 'update' ? await category('original') : null;
          if (original) {
            const created = await page.request.post('/api/admin/products', { headers, data: { name: name+' original', slug, category_id: original.id, price: '12.34', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 13, low_stock_threshold: 0 } });
            expect(created.status()).toBe(201);productId = (await created.json()).id as number;
            expect((await page.request.patch(`/api/admin/products/${productId}/stores/${store.id}`, { headers, data: { stock_quantity: 13, price: null } })).status()).toBe(200);
          }
          const warm = await page.request.get('/api/categories/'+target.id);expect(warm.status()).toBe(200);expect((await warm.json()).products_count).toBe(0);
          if (original) expect((await (await page.request.get('/api/categories/'+original.id)).json()).products_count).toBe(1);
          await page.goto(operation === 'create' ? '/admin/products/create' : '/admin/products/'+productId);
          await page.setViewportSize({ width, height: 1000 });
          await openAdminSection(page, 'Основное');
          const form = page.locator('main:visible form').filter({ has: page.locator('[name=category_id]') });
          await form.locator('[name=name]').fill(name);await form.locator('[name=slug]').fill(slug);
          await form.locator('[name=description]').fill('Preserved membership description');
          await openAdminSection(page, 'Цена и остатки');
          await form.locator('[name=price]').fill('27.75');
          await expect(form.locator('[name=stock_quantity]')).toHaveCount(0);
          await form.locator('[name=category_id]').selectOption(String(stale.id));
          expect((await page.request.delete('/api/admin/categories/'+stale.id, { headers })).status()).toBe(200);
          const method = operation === 'create' ? 'POST' : 'PATCH';const path = '/api/admin/products'+(operation === 'create' ? '' : '/'+productId);
          const failed = page.waitForResponse(response => response.request().method() === method && new URL(response.url()).pathname === path);
          await form.locator('button[type=submit]:visible').first().click();const rejected = await failed;expect(rejected.status()).toBe(404);
          const detail = (await rejected.json()).detail as string;expect(detail).toMatch(/Категория.*не найдена/i);
          await expect(form.getByText(detail, { exact: true })).toBeVisible();await expect(form.getByRole('alert')).toContainText(detail);
          await expect(form.locator('[name=name]')).toHaveValue(name);await expect(form.locator('[name=price]')).toHaveValue('27.75');await expect(form.locator('[name=description]')).toHaveValue('Preserved membership description');
          await expect(form.locator('[name=category_id]')).toHaveValue(String(stale.id));
          if (productId) {
            const unchanged = await (await page.request.get('/api/admin/products/'+productId, { headers })).json();expect(unchanged.category_id).toBe(original!.id);expect(Number(unchanged.price)).toBe(12.34);
          } else {
            const absent = await (await page.request.get('/api/admin/products?q='+encodeURIComponent(slug), { headers })).json();expect(absent.total).toBe(0);
          }
          await page.screenshot({ path: testInfo.outputPath(operation+'-category-error-'+width+'.png'), fullPage: true });
          await form.locator('[name=category_id]').selectOption(String(target.id));
          const retry = page.waitForResponse(response => response.request().method() === method && new URL(response.url()).pathname === path);
          await form.locator('button[type=submit]:visible').first().click();const saved = await retry;expect(saved.status()).toBe(operation === 'create' ? 201 : 200);
          if (operation === 'create') {
            await page.waitForURL(/\/admin\/products\/\d+$/);
            productId = Number(new URL(page.url()).pathname.split('/').pop());
          } else {
            expect((await saved.json()).id).toBe(productId);
            await expect(form.locator('button[data-quick-save][type=submit]')).toBeDisabled();
            await expect(page.getByText('Товар обновлен.', { exact: true })).toHaveCount(0);
          }
          await page.waitForLoadState('networkidle');
          await page.reload();await expect(form.locator('[name=category_id]')).toHaveValue(String(target.id));await expect(form.locator('[name=name]')).toHaveValue(name);await page.waitForLoadState('networkidle');
          const actual = await (await page.request.get('/api/admin/products/'+productId, { headers })).json();expect(actual.category_id).toBe(target.id);expect(Number(actual.price)).toBe(27.75);
          expect(actual.description).toBe('Preserved membership description');
          expect(actual.seo.meta_title).toContain(name);
          expect((await page.request.patch(`/api/admin/products/${productId}/stores/${store.id}`, { headers, data: { stock_quantity: 13, price: null } })).status()).toBe(200);
          expect((await (await page.request.get('/api/categories/'+target.id)).json()).products_count).toBe(1);
          if (original) expect((await (await page.request.get('/api/categories/'+original.id)).json()).products_count).toBe(0);
          await page.goto('/product/'+slug);await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();await expect(page.locator('main:visible nav:visible')).toContainText(target.name);
          await expect(page.locator('main:visible').getByText('27,75 ₽', { exact: true }).first()).toBeVisible();await page.reload();await expect(page.locator('main:visible nav:visible')).toContainText(target.name);
          await page.screenshot({ path: testInfo.outputPath(operation+'-client-category-'+width+'.png'), fullPage: true });
          await page.waitForLoadState('networkidle');
          // Leave the verified page before deleting its fixtures and starting the next viewport.
          await page.goto('about:blank');
        } finally {
          if (!productId) {
            const owned = await (await page.request.get('/api/admin/products?q='+suffix, { headers })).json();
            const matching = owned.items.filter((item: { id: number; name: string }) => item.name === name);
            expect(matching.length).toBeLessThanOrEqual(1);
            productId = matching[0]?.id as number | undefined;
          }
          if (productId) expect([200, 404]).toContain((await page.request.delete('/api/admin/products/'+productId, { headers })).status());
          for (const id of categoryIds) expect([200, 404]).toContain((await page.request.delete('/api/admin/categories/'+id, { headers })).status());
          await testInfo.attach('membership-owned-'+width, { body: JSON.stringify({ slug, categoryIds, productId }), contentType: 'application/json' });
        }
      }
      expect(consoleErrors.errors).toEqual([]);
    } finally {
      await page.close();
      for (const auth of [admin, customer]) expect((await context.request.post('/api/auth/logout', { headers: { Authorization: `Bearer ${auth.access_token}` }, data: { refresh_token: auth.refresh_token } })).status()).toBe(200);
    }
  });
}
