import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const busy of [false, true]) {
  test(`shop settings refresh on reload even with a recent persisted cache and busy=${busy}`, async ({ page, context, consoleErrors }, testInfo) => {
    const response = await page.request.get('/api/settings');
    expect(response.status()).toBe(200);
    const actual = await response.json();
    const cachedPhone = '+79990001005', cachedEmail = 'cached-contact@example.com';
    expect(actual.phone).not.toBe(cachedPhone);
    expect(actual.email).not.toBe(cachedEmail);
    await context.addInitScript(({ actual, cachedPhone, cachedEmail, busy }) => {
      if (!sessionStorage.getItem('settings_reload_prepared')) {
        localStorage.setItem('grocery_store_public_settings', JSON.stringify({ state: {
          settings: { ...actual, phone: cachedPhone, email: cachedEmail }, isLoading: busy, lastFetchedAt: Date.now(),
        }, version: 0 }));
        sessionStorage.setItem('settings_reload_prepared', 'true');
      }
      localStorage.setItem('pobeda_cookie_consent', 'accepted');
      localStorage.setItem('pwa_dismissed', String(Date.now()));
      localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
    }, { actual, cachedPhone, cachedEmail, busy });
    let reads = 0;
    page.on('response', response => { if (new URL(response.url()).pathname === '/api/settings' && response.status() === 200) reads++; });
    await page.goto('/feedback');
    const assertFresh = async () => {
      await page.waitForLoadState('networkidle');
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('grocery_store_public_settings') || '{}').state?.settings);
      expect(stored?.phone).toBe(actual.phone);
      expect(stored?.email).toBe(actual.email);
      await expect(page.locator(`a[href="tel:${cachedPhone}"]`)).toHaveCount(0);
      await expect(page.locator(`a[href="mailto:${cachedEmail}"]`)).toHaveCount(0);
    };
    await assertFresh();
    expect(reads).toBeGreaterThan(0);
    const before = reads;
    await page.reload();
    await assertFresh();
    expect(reads).toBeGreaterThan(before);
    await page.screenshot({ path: testInfo.outputPath('current-settings-after-reload.png'), fullPage: true });
    expect(consoleErrors.errors).toEqual([]);
  });
}
