import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page, context, baseURL }) => {
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token as string;
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => { sessionStorage.setItem('admin_access_token', token); localStorage.setItem('pobeda_cookie_consent', 'accepted'); localStorage.setItem('pwa_dismissed', String(Date.now())); }, token);
});

for (const inUse of [false, true]) {
  test(inUse ? 'category deletion with two products shows a visible error and preserves the editing form' : 'deleting a category after failed validation opens a clean creation form', async ({ page, consoleErrors }, testInfo) => {
    test.setTimeout(90_000);
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto('/admin/categories');
      const token = await page.evaluate(() => sessionStorage.getItem('admin_access_token'));
      const headers = { Authorization: `Bearer ${token}` };
      const suffix = Date.now();
      const name = 'Category deletion feedback '+suffix;
      let categoryId: number | undefined;
      const products: number[] = [];
      const form = page.locator('main:visible form').filter({ has: page.locator('[name=sort_order]') });
      try {
        const response = await page.request.post('/api/admin/categories', { headers, data: { name, slug: 'category-delete-feedback-'+suffix } });
        expect(response.status()).toBe(201);categoryId = (await response.json()).id;
        if (inUse) {
          for (let index = 0; index < 2; index++) {
            const product = await page.request.post('/api/admin/products', { headers, data: { name: 'Deletion guard '+suffix+' '+index, slug: 'category-delete-product-'+suffix+'-'+index, category_id: categoryId, price: 100, stock_quantity: 10, unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, low_stock_threshold: 0 } });
            expect(product.status()).toBe(201);products.push((await product.json()).id);
          }
        }
        await page.reload();await page.getByRole('button', { name: 'Редактировать '+name, exact: true }).click();
        await expect(form.locator('[name=name]')).toHaveValue(name);
        if (!inUse) {
          await form.locator('[name=sort_order]').fill('abc');
          await form.getByRole('button', { name: 'Сохранить', exact: true }).click();
          await expect(form.getByRole('alert')).toContainText('Порядок сортировки');
        }
        const deleted = page.waitForResponse(response => response.request().method() === 'DELETE' && new URL(response.url()).pathname === `/api/admin/categories/${categoryId}`);
        await form.getByRole('button', { name: 'Удалить категорию', exact: true }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
        expect((await deleted).status()).toBe(inUse ? 409 : 200);
        if (inUse) {
          await expect(form.getByRole('alert')).toContainText('В категории есть товары');
          await expect(form.getByRole('alert')).toBeInViewport();
          await expect(form.locator('[name=name]')).toHaveValue(name);
          const detail = await page.request.get(`/api/admin/categories/${categoryId}`, { headers });
          expect(detail.status()).toBe(200);expect((await detail.json()).products_count).toBe(2);
        } else {
          categoryId = undefined;
          await expect(form.getByRole('heading', { name: 'Создание', exact: true })).toBeVisible();
          await expect(form.getByRole('alert')).toHaveCount(0);
          await expect(form.locator('[name=name]')).toHaveValue('');
        }
        await page.screenshot({ path: testInfo.outputPath((inUse ? 'category-in-use-error-' : 'category-clean-form-after-delete-')+width+'.png'), fullPage: true });
      } finally {
        for (const id of products) expect((await page.request.delete(`/api/admin/products/${id}`, { headers })).status()).toBe(200);
        if (categoryId !== undefined) expect((await page.request.delete(`/api/admin/categories/${categoryId}`, { headers })).status()).toBe(200);
      }
    }
    expect(consoleErrors.errors).toEqual([]);
  });
}
