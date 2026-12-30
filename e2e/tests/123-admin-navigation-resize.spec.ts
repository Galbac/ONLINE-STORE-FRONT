import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const action of ['resize', 'current page link'] as const) {
  test('mobile admin drawer closes on ' + action + ' and releases scrolling', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
    const login = await page.request.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
    expect(login.status()).toBe(200);
    const auth = await login.json() as { access_token: string; refresh_token: string };
    try {
      await context.addCookies([{ name: 'admin_access_token', value: auth.access_token, url: new URL(baseURL!).origin }]);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/admin/dashboard');
      const trigger = page.locator('button[aria-controls="admin-navigation-panel"]');
      await expect(trigger).toHaveAccessibleName('Открыть меню навигации');
      const drawer = page.getByRole('dialog', { name: 'Навигация админки', exact: true });
      await expect(trigger).toBeVisible();
      await page.waitForLoadState('networkidle');
      await trigger.click();
      await expect(drawer).toBeVisible();
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await page.screenshot({ path: testInfo.outputPath('drawer.png'), animations: 'disabled', scale: 'css' });
      if (action === 'resize') {
        await page.setViewportSize({ width: 1440, height: 900 });
        await expect(drawer).toHaveCount(0);
        await expect(page.getByRole('navigation', { name: 'Разделы админки' })).toBeVisible();
        await expect.poll(() => page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
        await page.setViewportSize({ width: 768, height: 1024 });
      } else {
        await drawer.getByRole('link', { name: /Админ-панель/ }).click();
      }
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await expect(drawer).toHaveCount(0);
      await expect(page.locator('#admin-navigation-panel')).not.toBeInViewport();
      await expect(page.locator('#admin-navigation-panel')).toHaveAttribute('inert', '');
      await expect.poll(() => page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
      await trigger.click();
      await expect(drawer).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      if (action === 'resize') {
        // A cold load at this breakpoint previously hid both the drawer and the settings in WebKit.
        for (const width of [1024, 1029]) {
          await page.setViewportSize({ width, height: 960 });
          await page.goto('/admin/settings');
          await expect(page.locator('#admin-navigation-panel')).toBeInViewport();
          await expect(trigger).toBeHidden();
          const name = page.getByRole('textbox', { name: 'Название магазина', exact: true });
          await name.click();
          await expect(name).toBeFocused();
        }
      }
      expect(consoleErrors.errors).toEqual([]);
    } finally {
      await page.close();
      const logout = await context.request.post('/api/auth/logout', { headers: { Authorization: 'Bearer ' + auth.access_token }, data: { refresh_token: auth.refresh_token } });
      expect(logout.status()).toBe(200);
    }
  });
}
