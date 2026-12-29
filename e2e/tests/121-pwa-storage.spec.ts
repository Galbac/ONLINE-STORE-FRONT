import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const mode of ['unavailable', 'quota'] as const) {
  test('installation, login and cart work with cookies and browser storage ' + mode, async ({ page, context, consoleErrors }, testInfo) => {
    await context.addInitScript(mode => {
      if (mode === 'quota') {
        Storage.prototype.setItem = () => { throw new DOMException('Storage full', 'QuotaExceededError'); };
      } else {
        for (const name of ['localStorage', 'sessionStorage']) {
          Object.defineProperty(window, name, {
            configurable: true,
            get() { throw new DOMException('Storage unavailable', 'SecurityError'); },
          });
        }
      }
    }, mode);
    await page.goto('/install');
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(consoleErrors.errors).toEqual([]);
    await page.goto('/login?mode=form&next=%2Fcart');
    const login = page.getByRole('textbox', { name: 'Номер телефона' });
    await expect(login).toBeEnabled();
    await login.fill('+79990000003');
    await page.locator('main:visible input[type=password]').fill('StrongPassword123');
    const loggedIn = page.waitForResponse(r => r.url().endsWith('/api/session/login') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    const response = await loggedIn;
    expect(response.status()).toBe(200);
    let accessToken: string | undefined;
    try {
      await page.waitForURL('**/cart');
      accessToken = (await context.cookies()).find(cookie => cookie.name === 'access_token')?.value;
      expect(accessToken).toBeTruthy();
      const heading = page.getByRole('heading', { name: /^Корзина/ }).first();
      await expect(heading).toBeVisible();
      const consent = page.locator('[data-store-prompt="cookie"]');
      await consent.getByRole('button', { name: 'Понятно' }).click();
      await expect(consent).toBeHidden();
      await page.screenshot({ path: testInfo.outputPath('limited-storage.png') });
      const load = page.waitForResponse(r => new URL(r.url()).pathname === '/api/cart' && r.request().method() === 'GET');
      await page.reload();
      expect((await load).status()).toBe(200);
      await expect(heading).toBeVisible();
      expect(consoleErrors.errors).toEqual([]);
    } finally {
      const out = await context.request.post('/api/session/logout', {
        headers: { Authorization: 'Bearer ' + accessToken },
        data: {},
      });
      expect(out.status()).toBe(200);
    }
  });
}
