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
      const card = page.getByRole('heading', { name: 'Данные пользователя', exact: true }).locator('..');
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
