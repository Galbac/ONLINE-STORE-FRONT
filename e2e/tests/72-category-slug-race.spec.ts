import type { Response } from '@playwright/test';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('two category forms report a slug conflict truthfully and the losing draft can be corrected and saved', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(90_000);
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token as string;
  const headers = { Authorization: `Bearer ${token}` };
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => { sessionStorage.setItem('admin_access_token', token); localStorage.setItem('pobeda_cookie_consent', 'accepted'); localStorage.setItem('pwa_dismissed', String(Date.now())); }, token);
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const second = await context.newPage();
    await second.setViewportSize({ width, height: 1000 });
    const secondErrors: string[] = [];
    second.on('pageerror', error => secondErrors.push(error.message));
    second.on('console', message => { if (message.type() === 'error' && !message.text().includes('Failed to load resource') && !message.text().includes('favicon.ico')) secondErrors.push(message.text()); });
    const ids: number[] = [];
    const suffix = Date.now();
    const slug = 'category-ui-race-'+suffix;
    const names = ['Category concurrency '+suffix+' first', 'Category concurrency '+suffix+' second'] as const;
    const pages = [page, second] as const;
    const isCreated = (response: Response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/admin/categories';
    try {
      await Promise.all([page.goto('/admin/categories'), second.goto('/admin/categories')]);
      const forms = [
        page.locator('main form').filter({ has: page.locator('[name=meta_title]') }),
        second.locator('main form').filter({ has: second.locator('[name=meta_title]') }),
      ] as const;
      for (const index of [0, 1] as const) {
        await forms[index].locator('[name=name]').fill(names[index]);
        await forms[index].locator('[name=slug]').fill(slug);
        await forms[index].locator('[name=meta_title]').fill('Race SEO '+index);
      }
      const responses = [page.waitForResponse(isCreated), second.waitForResponse(isCreated)] as const;
      await Promise.all(forms.map(form => form.getByRole('button', { name: 'Сохранить', exact: true }).click()));
      const saved = await Promise.all(responses);
      expect(saved.map(response => response.status()).sort()).toEqual([201, 409]);
      const winner = saved[0].status() === 201 ? 0 : 1;
      const loser = winner === 0 ? 1 : 0;
      const body = await saved[winner].json();ids.push(body.id);
      expect(body.name).toBe(names[winner]);expect(body.seo.meta_title).toBe('Race SEO '+winner);
      await expect(forms[winner].locator('[name=meta_title]')).toHaveValue('Race SEO '+winner);
      await expect(forms[loser].getByRole('alert')).toContainText('Slug уже занят');
      await expect(forms[loser].getByRole('alert')).toBeInViewport();
      await expect(forms[loser].locator('[name=name]')).toHaveValue(names[loser]);
      await expect(forms[loser].locator('[name=slug]')).toHaveValue(slug);
      await expect(forms[loser].locator('[name=meta_title]')).toHaveValue('Race SEO '+loser);
      await pages[loser].screenshot({ path: testInfo.outputPath('category-slug-conflict-'+width+'.png'), fullPage: true });
      await forms[loser].locator('[name=slug]').fill(slug+'-retry');
      const retry = pages[loser].waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/admin/categories');
      await forms[loser].getByRole('button', { name: 'Сохранить', exact: true }).click();
      const retried = await retry;expect(retried.status()).toBe(201);const corrected = await retried.json();ids.push(corrected.id);
      expect(corrected.slug).toBe(slug+'-retry');expect(corrected.seo.meta_title).toBe('Race SEO '+loser);
      await expect(forms[loser].getByRole('alert')).toHaveCount(0);
      for (const [value, expectedName] of [[slug, names[winner]], [slug+'-retry', names[loser]]] as const) {
        const response = await page.request.get('/api/categories/slug/'+value);expect(response.status()).toBe(200);expect((await response.json()).name).toBe(expectedName);
      }
      const listed = await page.request.get('/api/admin/categories?q='+encodeURIComponent('Category concurrency '+suffix), { headers });
      expect(listed.status()).toBe(200);const list = await listed.json();expect(list.total).toBe(2);expect(list.items.map((item: { id: number }) => item.id).sort()).toEqual([...ids].sort());
      expect(secondErrors).toEqual([]);
    } finally {
      for (const id of ids) expect((await page.request.delete('/api/admin/categories/'+id, { headers })).status()).toBe(200);
      await testInfo.attach('category-race-fixtures-'+width, { body: JSON.stringify({ ids, slug }), contentType: 'application/json' });
      await second.close();
    }
  }
  expect(consoleErrors.errors).toEqual([]);
});
