import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page, context, baseURL }) => {
  const response = await page.request.get('/api/delivery/pickup-points?only_active=true');
  expect(response.status()).toBe(200);
  const store = (await response.json()).items[0] as { id: number };
  expect(store.id).toBeGreaterThan(0);
  await context.addCookies([{ name: 'current_store_id', value: String(store.id), url: new URL(baseURL!).origin }]);
  await context.addInitScript(store => { localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 })); }, store);
});

const roles = [
  ['admin', '+79990000001', true],
  ['manager', '+79990000002', true],
  ['customer', '+79990000003', false],
  ['courier', '+79990000004', false],
  ['picker', null, false],
  ['content_manager', null, false],
] as const;

for (const [role, phone, allowed] of roles) {
  test(`notification test tools enforce ${role} access on direct links and reload`, async ({ page, context, baseURL, consoleErrors }) => {
    let staff: { id: number; headers: { Authorization: string } } | undefined;
    let auth: { access_token: string; refresh_token: string } | undefined;
    const login = phone ?? '+7990' + Date.now().toString().slice(-7);
    try {
      if (!phone) {
        const admin = await page.request.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
        expect(admin.status()).toBe(200);
        const headers = { Authorization: `Bearer ${(await admin.json()).access_token}` };
        const created = await page.request.post('/api/admin/staff', { headers,
          data: { role, name: `Notification access ${role}`, phone: login, password: 'StrongPassword123' },
        });
        expect(created.status()).toBe(201);
        staff = { id: (await created.json()).id, headers };
      }
      const response = await page.request.post('/api/auth/login', { data: { login, password: 'StrongPassword123' } });
      expect(response.status()).toBe(200);
      auth = await response.json() as { access_token: string; refresh_token: string };
      const me = await page.request.get('/api/auth/me', { headers: { Authorization: `Bearer ${auth.access_token}` } });
      expect((await me.json()).role).toBe(role);
      const origin = new URL(baseURL!).origin;
      await context.addCookies([
        { name: 'access_token', value: auth.access_token, url: origin },
        { name: 'admin_access_token', value: auth.access_token, url: origin },
      ]);
      await context.addInitScript(() => { localStorage.setItem('pobeda_cookie_consent', 'accepted'); localStorage.setItem('pwa_dismissed', String(Date.now())); });
      await page.goto('/profile/notifications/test');
      for (const reload of [false, true]) {
        if (reload) await page.reload();
        await page.waitForLoadState('networkidle');
        const heading = page.getByRole('heading', { name: 'Тест уведомлений', exact: true });
        if (allowed) {
          await expect(heading).toBeVisible();
          await expect(page.getByRole('button', { name: 'Отправить email', exact: true })).toBeVisible();
        } else {
          await expect(page.getByRole('heading', { name: 'Страница не найдена', exact: true })).toBeVisible();
          await expect(heading).toHaveCount(0);
          await expect(page.getByRole('button', { name: 'Отправить email', exact: true })).toHaveCount(0);
        }
      }
      expect(consoleErrors.errors).toEqual([]);
    } finally {
      await page.close();
      try {
        if (auth) expect((await context.request.post('/api/auth/logout', { headers: { Authorization: `Bearer ${auth.access_token}` }, data: { refresh_token: auth.refresh_token } })).status()).toBe(200);
      } finally {
        if (staff) expect((await context.request.delete(`/api/admin/staff/${staff.id}`, { headers: staff.headers })).status()).toBe(200);
      }
    }
  });
}

test('a customer cannot open notification test tools with a forged admin cookie', async ({ page, context, baseURL, consoleErrors }) => {
  const response = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(response.status()).toBe(200);
  const auth = await response.json() as { access_token: string; refresh_token: string };
  try {
    const origin = new URL(baseURL!).origin;
    await context.addCookies([
      { name: 'access_token', value: auth.access_token, url: origin },
      { name: 'admin_access_token', value: 'forged-not-a-token', url: origin },
    ]);
    await page.goto('/profile/notifications/test');
    await expect(page.getByRole('heading', { name: 'Страница не найдена', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Тест уведомлений', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Отправить Telegram', exact: true })).toHaveCount(0);
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    await page.close();
    expect((await context.request.post('/api/auth/logout', { headers: { Authorization: `Bearer ${auth.access_token}` }, data: { refresh_token: auth.refresh_token } })).status()).toBe(200);
  }
});

test('registration code digits have individual accessible labels and preserve keyboard input', async ({ page, context }) => {
  await context.addInitScript(() => {
    sessionStorage.setItem('grocery_reg_draft', JSON.stringify({ email: 'otp-render@example.com', name: 'Проверка подписи', password: 'StrongPassword123' }));
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  });
  await page.goto('/register/verify');
  const first = page.getByRole('textbox', { name: 'Цифра 1 кода подтверждения', exact: true });
  await expect(first).toBeVisible();
  await first.focus();
  await page.keyboard.type('1234');
  for (const index of [1, 2, 3, 4]) await expect(page.getByRole('textbox', { name: `Цифра ${index} кода подтверждения`, exact: true })).toHaveValue(String(index));
});

test('staff-only mobile session opens the cart login on demand without background redirects', async ({ page, context, baseURL, consoleErrors, isMobile }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  const result = await page.request.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(result.status()).toBe(200);
  const auth = await result.json() as { access_token: string; refresh_token: string };
  try {
    await context.addCookies([{ name: 'admin_access_token', value: auth.access_token, url: new URL(baseURL!).origin }]);
    await context.addInitScript(token => {
      sessionStorage.setItem('admin_access_token', token);
      localStorage.setItem('pobeda_cookie_consent', 'accepted');
      localStorage.setItem('pwa_dismissed', String(Date.now()));
    }, auth.access_token);
    const preloads: string[] = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname === '/cart' || (url.pathname === '/login' && url.searchParams.get('next') === '/cart')) {
        preloads.push(url.pathname);
      }
    });
    await page.goto('/profile/notifications/test');
    await expect(page.getByRole('heading', { name: 'Тест уведомлений', exact: true })).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Мобильная навигация' });
    const cart = nav.getByRole('link', { name: 'Корзина', exact: true });
    await expect(cart).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(preloads).toEqual([]);
    await cart.click();
    await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === '/cart');
    if (isMobile) {
      const options = page.getByRole('main');
      await expect(options.getByRole('link', { name: 'Регистрация' })).toHaveAttribute('href', '/register?next=%2Fcart');
      await options.getByRole('link', { name: 'Войти', exact: true }).click();
      await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('mode') === 'form' && url.searchParams.get('next') === '/cart');
    }
    await expect(page.locator('input[type="password"]').first()).toBeVisible();
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    await page.close();
    const logout = await context.request.post('/api/auth/logout', { headers: { Authorization: 'Bearer ' + auth.access_token }, data: { refresh_token: auth.refresh_token } });
    expect(logout.status()).toBe(200);
  }
});
