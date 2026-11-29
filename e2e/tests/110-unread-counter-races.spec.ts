import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block', viewport: { width: 1440, height: 1000 } });

for (const scenario of ['read', 'changed', 'logout-hidden', 'account-switch', 'late-error'] as const) {
  test(`unread counter ${scenario} ignores an earlier request after its state changes`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
    const login = async (phone: string) => {
      const response = await page.request.post('/api/auth/login', { data: { login: phone, password: 'StrongPassword123' } });
      expect(response.status()).toBe(200);
      return (await response.json()).access_token as string;
    };
    const token = await login('+79990000003');
    const nextToken = scenario === 'account-switch' || scenario === 'late-error' ? await login('+79990000001') : undefined;
    await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
    await context.addInitScript(token => {
      localStorage.setItem('access_token', token);
      localStorage.setItem('pobeda_cookie_consent', 'accepted');
      localStorage.setItem('pwa_dismissed', String(Date.now()));
    }, token);
    let phase: 'initial' | 'hold-next' | 'recovery' = 'initial';
    let captured = false;
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const freshCount = scenario === 'read' ? 0 : scenario === 'changed' ? 3 : 2;
    await context.route('**/api/notifications/unread-count', async route => {
      if (phase === 'hold-next') {
        phase = 'recovery';
        captured = true;
        await pending;
        return route.fulfill(scenario === 'late-error'
          ? { status: 503, json: { detail: 'Earlier account request failed' } }
          : { json: { unread_count: 7 } });
      }
      return route.fulfill({ json: { unread_count: phase === 'initial' ? 5 : freshCount } });
    });
    const link = page.locator('header a[aria-label^="Уведомления"]');
    try {
      await page.goto('/');
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('aria-label', 'Уведомления, непрочитанных: 5');
      await page.waitForLoadState('networkidle');
      phase = 'hold-next';
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect.poll(() => captured).toBe(true);
      if (scenario === 'read' || scenario === 'changed') {
        await page.evaluate(event => window.dispatchEvent(new CustomEvent(event)), scenario === 'read' ? 'customer-notifications-read' : 'customer-notifications-changed');
      } else if (scenario === 'logout-hidden') {
        await page.evaluate(() => {
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
          localStorage.removeItem('access_token');
          sessionStorage.removeItem('access_token');
          document.cookie = 'access_token=; Max-Age=0; path=/';
          window.dispatchEvent(new Event('grocery-auth-changed'));
        });
      } else {
        await page.evaluate(token => {
          localStorage.setItem('access_token', token!);
          sessionStorage.removeItem('access_token');
          document.cookie = 'access_token=' + token + '; path=/';
          window.dispatchEvent(new Event('grocery-auth-changed'));
        }, nextToken);
      }
      const label = scenario === 'read' || scenario === 'logout-hidden' ? 'Уведомления' : `Уведомления, непрочитанных: ${freshCount}`;
      await expect(link).toHaveAttribute('aria-label', label);
      if (scenario === 'logout-hidden') await expect(link).toHaveAttribute('href', /\/login\?/);
      release();
      await page.waitForLoadState('networkidle');
      await expect(link).toHaveAttribute('aria-label', label);
      await page.screenshot({ path: testInfo.outputPath(`counter-${scenario}.png`), fullPage: true });
      expect(consoleErrors.errors).toEqual([]);
    } finally {
      release();
      await context.unroute('**/api/notifications/unread-count');
    }
  });
}
