import type { Response } from '@playwright/test';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('concurrent categories get unique public paths and an edit conflict preserves the draft', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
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
    const categoryList = (url: URL) => url.pathname === '/api/admin/categories';
    let resumeList!: () => void;
    const delayedList = new Promise<void>(resolve => { resumeList = resolve; });
    const isCreated = (response: Response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/admin/categories';
    try {
      await Promise.all([page.goto('/admin/categories'), second.goto('/admin/categories')]);
      await Promise.all(pages.map(tab => expect(tab.locator('html')).toHaveAttribute('data-live', '1')));
      // Exercise the server conflict before the second tab's change arrives.
      await context.route(categoryList, async route => {
        if (route.request().method() === 'GET') await delayedList;
        await route.fallback();
      });
      const forms = [
        page.locator('main:visible form').filter({ has: page.locator('[name=sort_order]') }),
        second.locator('main:visible form').filter({ has: second.locator('[name=sort_order]') }),
      ] as const;
      for (const index of [0, 1] as const) {
        await forms[index].locator('[name=name]').fill(names[index]);
        await forms[index].locator('[name=slug]').fill(slug);
        await forms[index].locator('[name=description]').fill('Race description '+index);
      }
      const responses = [page.waitForResponse(isCreated), second.waitForResponse(isCreated)] as const;
      await Promise.all(forms.map(form => form.getByRole('button', { name: 'Сохранить', exact: true }).click()));
      const saved = await Promise.all(responses);
      const bodies = await Promise.all(saved.map(async response => {
        const body = await response.json();
        if (response.status() === 201) ids.push(body.id);
        return body;
      }));
      expect(saved.map(response => response.status())).toEqual([201, 201]);
      expect(bodies.map(body => body.slug).sort()).toEqual([slug, slug + '-2']);
      const winner = bodies[0].slug === slug ? 0 : 1;
      const loser = winner === 0 ? 1 : 0;
      for (const index of [0, 1] as const) {
        expect(bodies[index].name).toBe(names[index]);
        expect(bodies[index].seo.meta_title).toContain(names[index]);
        expect(bodies[index].seo.meta_description).toBe('Race description ' + index);
        await expect(forms[index].locator('[name=slug]')).toHaveValue(bodies[index].slug);
        await expect(forms[index].locator('[name=description]')).toHaveValue('Race description ' + index);
      }
      await expect(forms[loser].getByRole('status')).toContainText(slug + '-2');
      const saveEdit = async (value: string) => {
        await forms[loser].locator('[name=slug]').fill(value);
        const response = pages[loser].waitForResponse(r => r.request().method() === 'PATCH' &&
          new URL(r.url()).pathname === '/api/admin/categories/' + bodies[loser].id);
        await forms[loser].getByRole('button', { name: 'Сохранить', exact: true }).click();
        return response;
      };
      expect((await saveEdit(slug)).status()).toBe(409);
      await expect(forms[loser].getByRole('alert')).toContainText('Slug уже занят');
      await expect(forms[loser].getByRole('alert')).toBeInViewport();
      await expect(forms[loser].locator('[name=name]')).toHaveValue(names[loser]);
      await expect(forms[loser].locator('[name=slug]')).toHaveValue(slug);
      await expect(forms[loser].locator('[name=description]')).toHaveValue('Race description '+loser);
      await pages[loser].screenshot({ path: testInfo.outputPath('category-slug-conflict-'+width+'.png'), fullPage: true });
      resumeList();
      for (const index of [0, 1] as const) {
        const other = index === 0 ? 1 : 0;
        await expect(forms[index].locator('select[name=parent_id] option[value="' + bodies[other].id + '"]')).toHaveText(names[other]);
      }
      await expect(forms[loser].locator('[name=slug]')).toHaveValue(slug);
      await forms[loser].getByRole('button', { name: 'Сохранить', exact: true }).click();
      await expect(forms[loser].getByRole('alert')).toContainText('Этот адрес страницы уже занят другой категорией.');
      const retried = await saveEdit(slug + '-retry');
      expect(retried.status()).toBe(200);
      const corrected = await retried.json();
      expect(corrected.id).toBe(bodies[loser].id);
      expect(corrected.slug).toBe(slug+'-retry');expect(corrected.seo.meta_title).toContain(names[loser]);
      expect(corrected.seo.meta_description).toBe('Race description '+loser);
      await expect(forms[loser].getByRole('alert')).toHaveCount(0);
      for (const [value, expectedName] of [[slug, names[winner]], [slug+'-retry', names[loser]]] as const) {
        const response = await page.request.get('/api/categories/slug/'+value);expect(response.status()).toBe(200);expect((await response.json()).name).toBe(expectedName);
      }
      const listed = await page.request.get('/api/admin/categories?q='+encodeURIComponent('Category concurrency '+suffix), { headers });
      expect(listed.status()).toBe(200);const list = await listed.json();expect(list.total).toBe(2);expect(list.items.map((item: { id: number }) => item.id).sort()).toEqual([...ids].sort());
      expect(secondErrors).toEqual([]);
    } finally {
      resumeList();
      await context.unroute(categoryList);
      for (const id of ids) expect((await page.request.delete('/api/admin/categories/'+id, { headers })).status()).toBe(200);
      await testInfo.attach('category-race-fixtures-'+width, { body: JSON.stringify({ ids, slug }), contentType: 'application/json' });
      await second.close();
    }
  }
  expect(consoleErrors.errors).toEqual([]);
});
