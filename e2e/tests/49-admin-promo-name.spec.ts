import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('promo creation validates the required name while editing allows clearing it', async ({ page, context, baseURL, consoleErrors }) => {
  test.setTimeout(90000);
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token;
  const headers = { Authorization: `Bearer ${token}` };
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
  const ownedCodes: string[] = [];
  try {
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto('/admin/promo-codes/create');
      await page.waitForLoadState('networkidle');
      const form = page.locator('form:visible').filter({ has: page.locator('[name=discount_type]') });
      const code = `NAME${Date.now()}${width}`;
      ownedCodes.push(code);
      await form.locator('[name=code]').fill(code);
      await form.locator('[name=discount_value]').fill('10');
      const submitted: string[] = [];
      const track = (request: import('@playwright/test').Request) => {
        if (new URL(request.url()).pathname === '/api/admin/promo-codes' && request.method() === 'POST') submitted.push(request.url());
      };
      page.on('request', track);
      await form.getByRole('button', { name: 'Создать промокод', exact: true }).click();
      await expect(form.locator('[name=name]')).toBeFocused();
      expect(await form.evaluate(form => form instanceof HTMLFormElement && form.checkValidity())).toBe(false);
      expect(submitted).toEqual([]);
      page.off('request', track);
      await form.locator('[name=name]').fill(`Promo name ${width}`);
      const created = page.waitForResponse(r => new URL(r.url()).pathname === '/api/admin/promo-codes' && r.request().method() === 'POST');
      await form.getByRole('button', { name: 'Создать промокод', exact: true }).click();
      const response = await created;
      expect(response.status()).toBe(201);
      const lookup = await page.request.get(`/api/admin/promo-codes?q=${code}`, { headers });
      expect(lookup.status()).toBe(200);
      const matches = (await lookup.json()).items;
      expect(matches).toHaveLength(1);
      const promo = matches[0];
      expect(promo.name).toBe(`Promo name ${width}`);
      await page.waitForURL(`**/admin/promo-codes/${promo.id}`);
      await page.waitForLoadState('networkidle');
      await form.locator('[name=name]').fill('');
      const updated = page.waitForResponse(r => new URL(r.url()).pathname === `/api/admin/promo-codes/${promo.id}` && r.request().method() === 'PATCH');
      const navigation = page.waitForEvent('framenavigated', frame => frame === page.mainFrame() && new URL(frame.url()).pathname === `/admin/promo-codes/${promo.id}`);
      await form.getByRole('button', { name: 'Сохранить', exact: true }).click();
      expect((await updated).status()).toBe(200);
      await navigation;
      await page.waitForLoadState('networkidle');
      await page.reload();
      await page.waitForLoadState('networkidle');
      await expect(form.locator('[name=name]')).toHaveValue('');
      const detail = await page.request.get(`/api/admin/promo-codes/${promo.id}`, { headers });
      expect(detail.status()).toBe(200);
      expect(await detail.json()).toMatchObject({ code, name: null });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    for (const code of ownedCodes) {
      const lookup = await page.request.get(`/api/admin/promo-codes?q=${code}`, { headers });
      expect(lookup.status()).toBe(200);
      for (const promo of (await lookup.json()).items) {
        expect(promo.code).toBe(code);
        expect((await page.request.delete(`/api/admin/promo-codes/${promo.id}`, { headers })).status()).toBe(200);
      }
    }
  }
});
