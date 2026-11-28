import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'allow' });

test('PWA manifest is discoverable in the initial head and remains recognized after navigation and reload', async ({ page, context, baseURL, browserName, consoleErrors }) => {
  const response = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(response.status()).toBe(200);
  const auth = await response.json() as { access_token: string; refresh_token: string };
  try {
    const origin = new URL(baseURL!).origin;
    await context.addCookies([{ name: 'access_token', value: auth.access_token, url: origin }]);
    await context.addInitScript(token => { localStorage.setItem('access_token', token); localStorage.setItem('pobeda_cookie_consent', 'accepted'); localStorage.setItem('pwa_dismissed', String(Date.now())); }, auth.access_token);
    for (const route of ['/', '/catalog', '/privacy']) {
      const document = await page.request.get(route);
      expect(document.status()).toBe(200);
      expect((await document.text()).split('</head>')[0]).toMatch(/<link\b[^>]*rel="manifest"[^>]*href="\/manifest\.webmanifest"/);
      await page.goto(route);
      await expect(page.locator('head link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
      await page.waitForLoadState('networkidle');
      const manifest = await page.request.get('/manifest.webmanifest');
      expect(manifest.status()).toBe(200);
      expect(await manifest.json()).toMatchObject({ id: '/', start_url: '/', display: 'standalone' });
      if (browserName === 'chromium') {
        const cdp = await context.newCDPSession(page);
        try {
          await cdp.send('Page.enable');
          await expect.poll(async () => (await cdp.send('Page.getAppManifest')).url).toBe(origin+'/manifest.webmanifest');
          expect((await cdp.send('Page.getAppManifest')).errors).toEqual([]);
        } finally {
          await cdp.detach();
        }
      }
    }
    await page.reload();
    await expect(page.locator('head link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
    await page.waitForLoadState('networkidle');
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    await page.close();
    expect((await context.request.post('/api/auth/logout', { headers: { Authorization: `Bearer ${auth.access_token}` }, data: { refresh_token: auth.refresh_token } })).status()).toBe(200);
  }
});
