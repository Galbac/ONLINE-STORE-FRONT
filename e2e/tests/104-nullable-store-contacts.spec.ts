import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const width of [390, 768, 1440]) {
  test(`nullable shop contacts at ${width}px follow saved settings on public and profile pages`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
    test.setTimeout(90000);
    const login = await page.request.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
    expect(login.status()).toBe(200);
    const headers = { Authorization: `Bearer ${(await login.json()).access_token}` };
    const response = await page.request.get('/api/admin/settings', { headers });
    expect(response.status()).toBe(200);
    const original = await response.json();
    const customer = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
    expect(customer.status()).toBe(200);
    const customerToken = (await customer.json()).access_token as string;
    await context.addCookies([{ name: 'access_token', value: customerToken, url: new URL(baseURL!).origin }]);
    await context.addInitScript(token => {
      localStorage.setItem('access_token', token);
      localStorage.setItem('pobeda_cookie_consent', 'accepted');
      localStorage.setItem('pwa_dismissed', String(Date.now()));
      localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
    }, customerToken);
    await page.setViewportSize({ width, height: 1000 });
    const phone = '+79990002404', email = 'configured-contact@example.com';
    try {
      for (const state of [
        { name: 'empty', phone: null, email: null },
        { name: 'phone', phone, email: null },
        { name: 'email', phone: null, email },
        { name: 'both', phone, email },
      ]) {
        expect((await page.request.patch('/api/admin/settings', { headers, data: { phone: state.phone, email: state.email } })).status()).toBe(200);
        const publicSettings = await page.request.get('/api/settings');
        expect(publicSettings.status()).toBe(200);
        const saved = await publicSettings.json();
        expect(saved.phone).toBe(state.phone);
        expect(saved.email).toBe(state.email);
        for (const route of ['/', '/feedback', '/privacy', '/profile']) {
          await page.goto(route);
          await expect(page.locator('html')).toHaveAttribute('data-live', '1');
          await page.waitForLoadState('networkidle');
          const phones = page.locator('a[href^="tel:"]'), emails = page.locator('a[href^="mailto:"]');
          if (state.phone === null) await expect(phones).toHaveCount(0);
          else {
            expect(await phones.count()).toBeGreaterThan(0);
            for (const link of await phones.all()) await expect(link).toHaveAttribute('href', `tel:${phone}`);
          }
          if (state.email === null) await expect(emails).toHaveCount(0);
          else {
            expect(await emails.count()).toBeGreaterThan(0);
            for (const link of await emails.all()) await expect(link).toHaveAttribute('href', `mailto:${email}`);
          }
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
          await page.screenshot({ path: testInfo.outputPath(`contact-${state.name}-${route === '/' ? 'home' : route.slice(1)}.png`), fullPage: true });
        }
      }
    } finally {
      expect((await page.request.patch('/api/admin/settings', { headers, data: { phone: original.phone, email: original.email } })).status()).toBe(200);
    }
    expect(consoleErrors.errors).toEqual([]);
  });
}
