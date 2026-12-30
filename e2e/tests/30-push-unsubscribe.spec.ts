import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('failed push unsubscribe preserves the native endpoint and retries disabling instead of creating a new subscription', async ({ page, context, baseURL }) => {
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token;
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    let active = true;
    const subscription = { endpoint: 'https://push.example.test/audit-endpoint', toJSON: () => ({ keys: { p256dh: 'audit-key', auth: 'audit-auth' } }), unsubscribe: async () => { active = false; return true; } };
    const registration = { pushManager: { getSubscription: async () => active ? subscription : null, subscribe: async () => { active = true; return subscription; } } };
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => registration, register: async () => registration, ready: Promise.resolve(registration), addEventListener: () => {}, removeEventListener: () => {} } });
    Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: 'granted', requestPermission: async () => 'granted' } });
    Object.defineProperty(window, 'PushManager', { configurable: true, value: function PushManager() {} });
  }, token);
  let reject = true, subscribed = true, attempts = 0;
  await context.route('**/api/notifications/push/status*', route => route.fulfill({ json: { enabled: true, is_subscribed: subscribed } }));
  await context.route('**/api/notifications/push/subscribe', route => route.fulfill({ json: { success: true } }));
  await context.route('**/api/notifications/push/unsubscribe', route => {
    attempts++;
    expect(route.request().postDataJSON().endpoint).toBe('https://push.example.test/audit-endpoint');
    if (reject) return route.fulfill({ status: 503, json: { detail: 'Audit unsubscribe unavailable' } });
    subscribed = false;
    return route.fulfill({ json: { success: true } });
  });
  await context.route('**/api/notifications/read-all', route => route.fulfill({ json: { updated_count: 0 } }));
  await context.route('**/api/notifications?*', route => route.fulfill({ json: { items: [], total: 0, unread_count: 0, limit: 20, page: 1, pages: 0 } }));
  await page.goto('/profile/notifications');
  await page.locator('main').getByRole('button', { name: 'Настройки', exact: true }).click();
  const disable = page.getByRole('button', { name: 'Отключить уведомления', exact: true });
  await expect(disable).toBeVisible();
  await disable.click();
  await expect(page.getByText('Не удалось изменить подписку. Попробуйте ещё раз.', { exact: true })).toBeVisible();
  expect(await page.evaluate(async () => Boolean(await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription()))).toBe(true);
  await expect(disable).toBeVisible();
  reject = false;
  await disable.click();
  await expect(page.getByText('Уведомления отключены на этом устройстве.', { exact: true })).toBeVisible();
  expect(attempts).toBe(2);
  expect(await page.evaluate(async () => await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription())).toBeNull();
  await expect(disable).toHaveCount(0);
});
