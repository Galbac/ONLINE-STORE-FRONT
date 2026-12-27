import { permissionLabel } from '../../src/entities/admin-staff/lib/permissionLabel';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('staff role options and previews display the actual API catalog', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  const login = await page.request.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  const headers = { Authorization: `Bearer ${token}` };
  const response = await page.request.get('/api/admin/roles', { headers });
  expect(response.status()).toBe(200);
  const roles = (await response.json()).items as { code: string; name: string; description: string; permissions: string[] }[];
  const me = await page.request.get('/api/admin/auth/me', { headers });
  expect(me.status()).toBe(200);
  const currentId = (await me.json()).id as number;
  const staff = await page.request.get('/api/admin/staff?limit=100', { headers });
  expect(staff.status()).toBe(200);
  const id = (await staff.json()).items.find((item: { id: number }) => item.id !== currentId)?.id as number;
  expect(id).toBeGreaterThan(0);
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => { sessionStorage.setItem('admin_access_token', token); localStorage.setItem('pobeda_cookie_consent', 'accepted'); }, token);
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const screen of ['create', 'detail'] as const) {
      await page.goto(screen === 'create' ? '/admin/staff/create' : `/admin/staff/${id}`);
      if (screen === 'detail' && width < 1024) await page.locator('summary:visible').filter({ hasText: 'Смена роли' }).click();
      const select = page.locator('select[name=role]:visible');
      await expect(select).toBeVisible();
      if (screen === 'create') {
        await expect(select).toHaveValue('');
        await expect(select).toHaveAttribute('required', '');
        await expect(select.locator('option[value=""]')).toHaveCount(1);
      } else {
        await expect(select).not.toHaveValue('');
      }
      expect(await select.locator('option:not([value=""])').evaluateAll(options => options.map(option => ({ code: (option as HTMLOptionElement).value, name: option.textContent?.trim() })))).toEqual(roles.map(({ code, name }) => ({ code, name })));
      for (const role of roles) {
        await select.selectOption(role.code);
        const card = screen === 'create' ? page.getByRole('heading', { name: 'Права роли', exact: true }).locator('..') : page.locator('details').filter({ has: select });
        await expect(card.getByText(role.description, { exact: true }).and(page.locator('p'))).toBeVisible();
        if (screen === 'create') {
          expect(await card.locator('span').allTextContents()).toEqual(role.permissions.map(permissionLabel));
        } else {
          await expect(card.getByText(`Прав доступа: ${role.permissions.length.toLocaleString('ru-RU')}`, { exact: true })).toBeVisible();
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await page.screenshot({ path: testInfo.outputPath(`roles-${screen}-${role.code}-${width}.png`), fullPage: true });
      }
      await page.waitForLoadState('networkidle');
    }
  }
  expect(consoleErrors.errors).toEqual([]);
});
