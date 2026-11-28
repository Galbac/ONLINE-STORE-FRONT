import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const operation of ['registration', 'checkout'] as const) {
test(`${operation} preserves a full phone when filling an empty field and inserting after focus`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  const login = operation === 'checkout' ? await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } }) : null;
  if (login) expect(login.status()).toBe(200);
  const auth = login ? await login.json() as { access_token: string; refresh_token: string } : null;
  const stores = await page.request.get('/api/delivery/pickup-points');
  expect(stores.status()).toBe(200);
  const store = (await stores.json()).items[0] as { id: number };
  await context.addCookies([{ name: 'current_store_id', value: String(store.id), url: new URL(baseURL!).origin }]);
  if (auth) await context.addCookies([{ name: 'access_token', value: auth.access_token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(({ store, token }) => {
    localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
    if (token) localStorage.setItem('access_token', token);
  }, { store, token: auth?.access_token });
  await context.addInitScript(() => {
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
  });
  try { for (const width of [390, 768, 1440]) {
    await page.goto(operation === 'registration' ? '/register' : '/checkout');
    await page.setViewportSize({ width, height: 1000 });
    const phone = page.locator('main:visible input[type=tel]');
    const name = operation === 'registration'
      ? page.locator('main:visible [name=name]')
      : page.locator('main:visible').getByRole('textbox', { name: /^Имя/ });
    await expect(phone).toBeVisible();
    await phone.fill('');
    await name.fill('Phone preservation audit');
    await phone.fill('+79948001234');
    await expect(phone).toHaveValue('+7 (994) 800-12-34');
    await phone.fill('');
    await name.focus();
    await phone.focus();
    // insertText exercises native text insertion, without mocking the field or API.
    await page.keyboard.insertText('+79948005678');
    await expect(phone).toHaveValue('+7 (994) 800-56-78');
    await phone.fill('89948004321');
    await expect(phone).toHaveValue('+7 (994) 800-43-21');
    await phone.fill('9948004321');
    await expect(phone).toHaveValue('+7 (994) 800-43-21');
    await page.screenshot({ path: testInfo.outputPath(operation+'-phone-'+width+'.png'), fullPage: true });
    await page.waitForLoadState('networkidle');
  }
  expect(consoleErrors.errors).toEqual([]);
  } finally {
    await page.close();
    if (auth) expect((await context.request.post('/api/auth/logout', { headers: { Authorization: `Bearer ${auth.access_token}` }, data: { refresh_token: auth.refresh_token } })).status()).toBe(200);
  }
});
}
