import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const operation of ['reset', 'change'] as const) {
  test(`${operation} password requires lowercase letters before sending the API request`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
    test.setTimeout(90_000);
    const login = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
    expect(login.status()).toBe(200);
    const auth = await login.json() as { access_token: string; refresh_token: string };
    const stores = await page.request.get('/api/delivery/pickup-points');
    expect(stores.status()).toBe(200);
    const store = (await stores.json()).items[0] as { id: number };
    const path = '/api/auth/'+(operation === 'reset' ? 'reset-password' : 'change-password');
    const headers = { Authorization: `Bearer ${auth.access_token}` };
    try {
      await context.addCookies([{ name: 'access_token', value: auth.access_token, url: new URL(baseURL!).origin }, { name: 'current_store_id', value: String(store.id), url: new URL(baseURL!).origin }]);
      await context.addInitScript(({ token, store }) => {
        localStorage.setItem('access_token', token);
        localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
        localStorage.setItem('pobeda_cookie_consent', 'accepted');
        localStorage.setItem('pwa_dismissed', String(Date.now()));
        localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
      }, { token: auth.access_token, store });
      let requests = 0;
      const submitPaths = operation === 'reset' ? [path] : [path, '/api/session/change-password'];
      page.on('request', request => {
        if (request.method() === 'POST' && submitPaths.includes(new URL(request.url()).pathname)) requests++;
      });
      const outcomes: unknown[] = [];
      for (const width of [390, 768, 1440]) {
        const password = width === 768 ? 'ПАРОЛЬ123' : 'UPPERCASE123';
        const body = operation === 'reset'
          ? { token: 'audit-policy-invalid-token', new_password: password, new_password_confirm: password }
          : { current_password: 'AuditWrongCurrentPassword123', new_password: password, new_password_confirm: password };
        const invalid = await page.request.post(path, { headers, data: body });
        expect(invalid.status()).toBe(400);
        expect((await invalid.json()).detail).toContainEqual(expect.objectContaining({
          loc: ['body', 'new_password'], msg: 'Пароль должен содержать заглавную и строчную буквы и цифру',
        }));
        await page.goto(operation === 'reset' ? '/reset-password?token=audit-policy-invalid-token' : '/profile/change-password');
        await page.setViewportSize({ width, height: 1000 });
        const form = page.locator('main:visible form');
        if (operation === 'reset') {
          await form.locator('#reset-password').fill(password);
          await form.locator('#reset-passwordConfirm').fill(password);
          await expect(form.getByText('Минимум одна строчная буква', { exact: true })).toBeVisible();
        } else {
          await form.locator('[name=current_password]').fill('AuditWrongCurrentPassword123');
          await form.locator('[name=new_password]').fill(password);
          await form.locator('[name=new_password_confirm]').fill(password);
        }
        const before = requests;
        await form.locator('button[type=submit]').click();
        await expect(form.getByRole('alert')).toContainText(operation === 'reset' ? 'Пароль не соответствует требованиям безопасности.' : 'Минимум 8 символов, хотя бы одна цифра, заглавная и строчная буквы.');
        expect(requests).toBe(before);
        await expect(form.locator(operation === 'reset' ? '#reset-password' : '[name=new_password]')).toHaveValue(password);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({ path: testInfo.outputPath(operation+'-lowercase-required-'+width+'.png'), fullPage: true });
        await page.waitForLoadState('networkidle');
        expect(requests).toBe(before);
        outcomes.push({ width, password_kind: width === 768 ? 'Cyrillic uppercase' : 'ASCII uppercase', API_status: 400, UI_request_count: requests-before, draft_preserved: true });
      }
      // Schema-valid passwords reach token validation; this cannot change any password.
      for (const password of ['StrongPassword123', 'ПарольНовый123']) {
        const accepted = await page.request.post('/api/auth/reset-password', { data: { token: 'audit-policy-invalid-token', new_password: password, new_password_confirm: password } });
        expect(accepted.status()).toBe(401);
        expect((await accepted.json()).detail).toBe('Недействительный или истёкший токен восстановления');
      }
      expect(consoleErrors.errors).toEqual([]);
      await testInfo.attach('password-policy-contract', { body: JSON.stringify(outcomes), contentType: 'application/json' });
    } finally {
      await page.close();
      expect((await context.request.post('/api/auth/logout', { headers, data: { refresh_token: auth.refresh_token } })).status()).toBe(200);
    }
  });
}
