import { randomInt, randomUUID } from 'node:crypto';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('staff duplicates, deactivation and role changes agree with existing browser sessions', async ({ page, browser, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(180000);
  const login = await page.request.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const admin = (await login.json()).access_token as string;
  const headers = { Authorization: `Bearer ${admin}` };
  const origin = new URL(baseURL!).origin;
  await context.addCookies([{ name: 'admin_access_token', value: admin, url: origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, admin);
  const owned: number[] = [];
  page.on('dialog', dialog => dialog.accept());
  try {
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      const suffix = `${randomUUID()}-${width}`;
      const phoneNumber = randomInt(1_000_000_000);
      const phone = '+79' + String(phoneNumber).padStart(9, '0');
      const otherPhone = '+79' + String((phoneNumber + 1) % 1_000_000_000).padStart(9, '0');
      const email = `staff-session-${suffix}@example.com`;
      const name = `Проверка сессии сотрудника ${suffix}`;
      await page.goto('/admin/staff/create');
      const created = await page.request.post('/api/admin/staff', { headers, data: { name, phone, email, role: 'manager', password: 'StrongPassword123' } });
      expect(created.status()).toBe(201);
      const staff = await created.json();
      owned.push(staff.id);
      const form = page.locator('form:visible').filter({ has: page.locator('[name=password]') });
      await form.locator('[name=name]').fill(`Дубликат ${suffix}`);
      await form.locator('[name=phone]').focus();
      await expect(form.locator('[name=phone]')).toHaveAttribute('placeholder', '+7 (___) ___-__-__');
      await page.keyboard.insertText(phone);
      await expect(form.locator('[name=phone]')).toHaveValue(`+7 (${phone.slice(2, 5)}) ${phone.slice(5, 8)}-${phone.slice(8, 10)}-${phone.slice(10)}`);
      await form.locator('[name=email]').fill(`second-${email}`);
      await form.locator('[name=password]').fill('StrongPassword123');
      await form.locator('[name=role]').selectOption('manager');
      const reject = async (reason: 'телефоном' | 'email') => {
        await expect(form.locator('[name=name]')).toHaveValue(`Дубликат ${suffix}`);
        const response = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/admin/staff');
        await form.getByRole('button', { name: 'Создать сотрудника', exact: true }).click();
        const result = await response;
        if (result.status() === 201) owned.push((await result.json()).id);
        expect(result.status()).toBe(409);
        expect((await result.json()).detail).toContain(reason);
        await expect(page.locator('main').getByRole('alert')).toBeVisible();
        await expect(page.locator('main').getByRole('alert')).toBeFocused();
        await expect(page.locator('main').getByRole('alert')).toBeInViewport({ ratio: 1 });
        await expect(form.locator('[name=name]')).toHaveValue(`Дубликат ${suffix}`);
      };
      await reject('телефоном');
      await form.locator('[name=phone]').fill(otherPhone);
      await form.locator('[name=email]').fill(email);
      await reject('email');
      await page.screenshot({ path: testInfo.outputPath(`duplicate-staff-${width}.png`), fullPage: true });

      const signedIn = await page.request.post('/api/admin/auth/login', { data: { login: phone, password: 'StrongPassword123' } });
      expect(signedIn.status()).toBe(200);
      const session = await signedIn.json();
      const employeeContext = await browser.newContext({ viewport: { width, height: 1000 }, serviceWorkers: 'block' });
      try {
        await employeeContext.addCookies([{ name: 'admin_access_token', value: session.access_token, url: origin }]);
        await employeeContext.addInitScript(auth => {
          if (!sessionStorage.getItem('session_prepared')) {
            sessionStorage.setItem('admin_access_token', auth.access_token);
            sessionStorage.setItem('admin_refresh_token', auth.refresh_token);
            sessionStorage.setItem('session_prepared', 'true');
          }
          localStorage.setItem('pobeda_cookie_consent', 'accepted');
        }, session);
        const employee = await employeeContext.newPage();
        const pageErrors: string[] = [];
        employee.on('pageerror', error => pageErrors.push(error.message));
        await employee.goto(`${origin}/admin/staff`);
        await expect(employee.getByRole('heading', { name: 'Сотрудники', exact: true })).toBeVisible();
        expect((await employee.request.get(`${origin}/api/admin/auth/me`, { headers: { Authorization: `Bearer ${session.access_token}` } })).status()).toBe(200);

        await page.goto(`/admin/staff/${staff.id}`);
        if (width < 1024) await page.locator('summary:visible').filter({ hasText: 'Опасная зона' }).click();
        if (width < 1024) await page.locator('summary:visible').filter({ hasText: 'Редактирование' }).click();
        const editor = page.locator('form:visible').filter({ has: page.locator('[name=is_active]') });
        const deactivate = page.getByRole('button', { name: 'Деактивировать', exact: true });
        const nameField = editor.locator('[name=name]');
        await expect(deactivate).toBeEnabled();
        await nameField.fill(name + ' draft');
        await expect(deactivate).toBeDisabled();
        await expect(page.getByText('Перед деактивацией сохраните изменения', { exact: false })).toBeVisible();
        await nameField.fill(name);
        await expect(deactivate).toBeEnabled();
        const deactivated = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/admin/staff/${staff.id}`);
        await deactivate.click();
        expect((await deactivated).status()).toBe(200);
        await expect(deactivate).toBeDisabled();
        expect((await employee.request.get(`${origin}/api/admin/auth/me`, { headers: { Authorization: `Bearer ${session.access_token}` } })).status()).toBe(403);
        await page.waitForLoadState('networkidle');
        await employee.reload();
        await expect(employee).toHaveURL(/\/admin\/login/);
        await employee.waitForLoadState('networkidle');
        await expect.poll(() => employee.evaluate(() => sessionStorage.getItem('admin_access_token') === null && sessionStorage.getItem('admin_refresh_token') === null)).toBe(true);
        expect((await employeeContext.cookies()).some(cookie => cookie.name === 'admin_access_token')).toBe(false);
        await employee.screenshot({ path: testInfo.outputPath(`deactivated-session-${width}.png`), fullPage: true });

        await expect(editor.locator('[name=is_active]')).toHaveValue('false');
        await editor.locator('[name=name]').fill(name + ' edit');
        const renamed = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/admin/staff/${staff.id}`);
        await editor.getByRole('button', { name: 'Сохранить', exact: true }).click();
        expect((await (await renamed).json()).is_active).toBe(false);
        await expect(editor.locator('[name=is_active]')).toHaveValue('false');
        await editor.locator('[name=is_active]').selectOption('true');
        const activated = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/admin/staff/${staff.id}`);
        await editor.getByRole('button', { name: 'Сохранить', exact: true }).click();
        expect((await activated).status()).toBe(200);
        await expect(page.getByRole('button', { name: 'Деактивировать', exact: true })).toBeEnabled();
        await employee.locator('[name=login]:visible').fill(phone);
        await employee.locator('[name=password]:visible').fill('StrongPassword123');
        await employee.locator('[type=submit]:visible').click();
        await employee.waitForURL(url => !url.pathname.includes('/admin/login'));
        await employee.waitForLoadState('networkidle');
        await employee.goto(`${origin}/admin/staff`);
        await expect(employee.getByRole('heading', { name: 'Сотрудники', exact: true })).toBeVisible();

        if (width < 1024) await page.locator('summary:visible').filter({ hasText: 'Смена роли' }).click();
        const roleForm = page.locator('form:visible').filter({ has: page.locator('[name=role]') });
        await roleForm.locator('[name=role]').selectOption('picker');
        const changed = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/admin/staff/${staff.id}/role`);
        await roleForm.getByRole('button', { name: 'Сменить роль', exact: true }).click();
        expect((await changed).status()).toBe(200);
        await expect(roleForm.locator('[name=role]')).toHaveValue('picker');
        const currentToken = await employee.evaluate(() => localStorage.getItem('admin_access_token') ?? sessionStorage.getItem('admin_access_token'));
        const denied = await employee.request.get(`${origin}/api/admin/staff`, { headers: { Authorization: `Bearer ${currentToken}` } });
        expect(denied.status()).toBe(403);
        await page.waitForLoadState('networkidle');
        await employee.reload();
        await expect(employee.getByRole('heading', { name: 'Недостаточно прав', exact: true })).toBeVisible();
        await employee.screenshot({ path: testInfo.outputPath(`changed-role-${width}.png`), fullPage: true });
        const stored = await (await page.request.get(`/api/admin/staff/${staff.id}`, { headers })).json();
        expect(stored.is_active).toBe(true);
        expect(stored.role).toBe('picker');
        expect(pageErrors).toEqual([]);
      } finally {
        await employeeContext.close();
      }
      await page.waitForLoadState('networkidle');
    }
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    for (const id of owned) expect((await page.request.delete(`/api/admin/staff/${id}`, { headers })).status()).toBe(200);
  }
});
