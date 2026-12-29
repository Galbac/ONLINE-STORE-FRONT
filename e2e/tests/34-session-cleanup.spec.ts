import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('logout clears browser cookies even when the API rejects the access token', async ({ page, context }) => {
  const login = await page.request.post('/api/session/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token;
  const refresh = (await context.cookies()).find(cookie => cookie.name === 'grocery_refresh_token');
  expect(refresh?.httpOnly).toBe(true);
  try {
    const response = await page.request.post('/api/session/logout', {
      headers: { Authorization: 'Bearer invalid-access-token' }, data: { refresh_token: '__cookie__' },
    });
    expect(response.status()).toBe(401);
    expect((await context.cookies()).filter(cookie => ['grocery_refresh_token', 'grocery_session'].includes(cookie.name))).toEqual([]);
    expect((await page.request.post('/api/session/refresh', { data: {} })).status()).toBe(401);
  } finally {
    expect((await page.request.post('/api/auth/logout', {
      headers: { Authorization: `Bearer ${token}` }, data: { refresh_token: refresh!.value },
    })).status()).toBe(200);
  }
});

test('successful account deletion clears the HttpOnly browser session before guest navigation', async ({ page, context, isMobile }) => {
  await context.addInitScript(() => {
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  });
  await page.goto('/login?mode=form&next=/profile');
  await page.getByRole('textbox', { name: 'Номер телефона' }).fill('+79990000003');
  await page.locator('main:visible input[type=password]').fill('StrongPassword123');
  await page.locator('main:visible [type=submit]').click();
  await page.waitForURL(url => url.pathname === '/profile');
  const refresh = (await context.cookies()).find(cookie => cookie.name === 'grocery_refresh_token');
  const token = await page.evaluate(() => localStorage.getItem('access_token') ?? sessionStorage.getItem('access_token'));
  expect(refresh).toBeDefined();
  await page.route('**/api/users/me', route => route.request().method() === 'DELETE'
    ? route.fulfill({ json: { message: 'Аккаунт успешно удалён' } }) : route.continue());
  await page.route('**/api/session/logout', route => route.continue({
    headers: { ...route.request().headers(), authorization: 'Bearer invalid-access-token' },
  }));
  try {
    await page.locator('main:visible').getByRole('button', { name: 'Удалить аккаунт', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Удаление аккаунта', exact: true });
    await dialog.getByLabel('Пароль от аккаунта для подтверждения:', { exact: true }).fill('StrongPassword123');
    await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button', { name: 'Удалить аккаунт', exact: true }).click();
    await page.waitForURL(url => url.pathname === (isMobile ? '/login' : '/'));
    if (isMobile) expect(new URL(page.url()).searchParams.get('next')).toBe('/');
    expect((await context.cookies()).filter(cookie => ['grocery_refresh_token', 'grocery_session', 'access_token'].includes(cookie.name))).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('access_token'))).toBeNull();
    expect((await page.request.post('/api/session/refresh', { data: {} })).status()).toBe(401);
  } finally {
    expect((await page.request.post('/api/auth/logout', {
      headers: { Authorization: `Bearer ${token}` }, data: { refresh_token: refresh!.value },
    })).status()).toBe(200);
  }
});
