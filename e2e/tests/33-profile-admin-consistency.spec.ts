import { openAdminSection } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('marketing consent reports a failed save, allows retry, and persists the server result', async ({ page, context, baseURL }) => {
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token;
  const headers = { Authorization: `Bearer ${token}` };
  const original = await (await page.request.get('/api/users/me', { headers })).json();
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, token);
  let fail = true;
  await page.route('**/api/users/marketing-consent', route => fail
    ? route.fulfill({ status: 503, json: { detail: 'Не удалось сохранить согласие: тестовый сбой' } })
    : route.continue());
  try {
    await page.goto('/profile');
    const checkbox = page.getByRole('checkbox', { name: /Рассылки и акции/ });
    await expect(checkbox).toBeChecked({ checked: original.marketing_consent });
    await checkbox.click();
    await expect(page.locator('main').getByRole('alert')).toContainText('Не удалось сохранить согласие: тестовый сбой');
    await expect(checkbox).toBeChecked({ checked: original.marketing_consent });
    expect((await (await page.request.get('/api/users/me', { headers })).json()).marketing_consent).toBe(original.marketing_consent);
    fail = false;
    await checkbox.click();
    await expect(checkbox).toBeChecked({ checked: !original.marketing_consent });
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
    await page.reload();
    await expect(checkbox).toBeChecked({ checked: !original.marketing_consent });
  } finally {
    expect((await page.request.patch('/api/users/marketing-consent', { headers, data: { marketing_consent: original.marketing_consent } })).status()).toBe(200);
  }
});

test('admin customer details contain long names and email within the card at every viewport', async ({ page, context, baseURL }) => {
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token;
  const headers = { Authorization: `Bearer ${token}` };
  const original = await (await page.request.get('/api/admin/users/3', { headers })).json();
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => { sessionStorage.setItem('admin_access_token', token); }, token);
  try {
    expect((await page.request.patch('/api/admin/users/3', { headers, data: {
      name: 'Оченьдлинноеимяклиента'.repeat(4), email: `${'longemail'.repeat(7)}@example.com`,
    } })).status()).toBe(200);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto('/admin/users/3');
      const card = await openAdminSection(page, 'Данные пользователя');
      await expect(card).toBeVisible();
      expect(await card.evaluate(element => {
        const box = element.getBoundingClientRect();
        return [...element.querySelectorAll('span')].every(child => {
          const rect = child.getBoundingClientRect();
          return rect.left >= box.left && rect.right <= box.right && child.scrollWidth <= child.clientWidth + 1;
        });
      })).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
  } finally {
    expect((await page.request.patch('/api/admin/users/3', { headers, data: { name: original.name, email: original.email } })).status()).toBe(200);
  }
});

test('profile retries both reads after an outage without losing the session', async ({ customer, context, consoleErrors }, testInfo) => {
  const { page } = customer;
  let calls = 0;
  let userReads = 0;
  page.on('request', req => {
    if (new URL(req.url()).pathname === '/api/users/me' && req.method() === 'GET') userReads++;
  });
  await context.route('**/api/profile', route => ++calls === 1
    ? route.fulfill({ status: 503, json: { detail: 'Профиль временно недоступен' } })
    : route.continue());
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Не удалось загрузить профиль' })).toBeVisible();
  const retry = page.getByRole('button', { name: 'Повторить загрузку профиля', exact: true });
  await expect(retry).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('profile-unavailable.png') });
  await retry.click();
  await expect(page.locator('main:visible input[type=checkbox]')).toBeEnabled();
  expect(calls).toBe(2);
  expect(userReads).toBe(2);
  await expect(page).toHaveURL(/\/profile$/);
  expect(consoleErrors.errors).toEqual([]);
});

test('profile restores fresh data after returning to an interrupted request', async ({ customer, context, consoleErrors }) => {
  const { page } = customer;
  const reads = { profile: 0, me: 0 };
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  for (const [key, path] of [['profile', '/api/profile'], ['me', '/api/users/me']] as const) {
    await context.route('**' + path, async route => {
      if (++reads[key] === 1) {
        await gate;
        return route.fulfill({ status: 503, json: { detail: 'Устаревший ответ' } });
      }
      return route.continue();
    });
  }
  try {
    await page.goto('/profile');
    await expect.poll(() => ({ ...reads })).toEqual({ profile: 1, me: 1 });
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await expect.poll(() => ({ ...reads })).toEqual({ profile: 2, me: 2 });
    await expect(page.locator('main:visible input[type=checkbox]')).toBeEnabled();
  } finally {
    release();
  }
  await page.waitForLoadState('networkidle');
  await expect(page.locator('main:visible input[type=checkbox]')).toBeEnabled();
  await expect(page.getByRole('heading', { name: 'Не удалось загрузить профиль' })).toHaveCount(0);
  expect(consoleErrors.errors).toEqual([]);
});

test('profile requests private destinations only after navigation', async ({ customer, consoleErrors }) => {
  const { page } = customer;
  const destinations = ['/profile/change-password', '/profile/notifications'];
  const requests: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (destinations.includes(path)) requests.push(path);
  });
  await page.goto('/profile');
  const main = page.getByRole('main');
  const password = main.locator('a[href="/profile/change-password"]').first();
  const notifications = page.locator('a[href="/profile/notifications"]:visible').first();
  await expect(password).toBeVisible();
  await notifications.scrollIntoViewIfNeeded();
  await page.waitForLoadState('networkidle');
  expect(requests).toEqual([]);
  await password.click();
  await expect(page).toHaveURL(url => url.pathname === '/profile/change-password');
  await expect(page.locator('input[name="current_password"]:visible')).toBeEnabled();
  expect(requests).toContain('/profile/change-password');
  expect(requests).not.toContain('/profile/notifications');
  expect(consoleErrors.errors).toEqual([]);
});
