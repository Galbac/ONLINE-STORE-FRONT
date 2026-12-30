import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const mode of ['false', 'throw', 'already-removed']) {
  test(`native push unsubscribe ${mode} preserves the disabling intent and never silently resubscribes`, async ({ page, context, baseURL, consoleErrors }) => {
    const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
    expect(auth.status()).toBe(200);
    const token = (await auth.json()).access_token;
    await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
    await context.addInitScript(({ token, mode }) => {
      localStorage.setItem('access_token', token);
      localStorage.setItem('pobeda_cookie_consent', 'accepted');
      localStorage.setItem('pwa_dismissed', String(Date.now()));
      const state = window as Window & { __auditNativeUnsubscribeMode?: string };
      state.__auditNativeUnsubscribeMode = mode;
      let active = true;
      const subscription = {
        endpoint: 'https://push.example.test/audit-native-endpoint',
        toJSON: () => ({ keys: { p256dh: 'audit-key', auth: 'audit-auth' } }),
        unsubscribe: async () => {
          if (state.__auditNativeUnsubscribeMode === 'throw') throw new Error('Audit browser unsubscribe failure');
          if (state.__auditNativeUnsubscribeMode === 'false') return false;
          active = false;
          return state.__auditNativeUnsubscribeMode !== 'already-removed';
        },
      };
      const registration = { pushManager: { getSubscription: async () => active ? subscription : null, subscribe: async () => { active = true; return subscription; } } };
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => registration, register: async () => registration, ready: Promise.resolve(registration), addEventListener: () => {}, removeEventListener: () => {} } });
      Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: 'granted', requestPermission: async () => 'granted' } });
      Object.defineProperty(window, 'PushManager', { configurable: true, value: function PushManager() {} });
    }, { token, mode });
    let subscribed = true, unsubscribeAttempts = 0, subscribeAttempts = 0;
    await context.route('**/api/notifications/push/status*', route => route.fulfill({ json: { enabled: true, is_subscribed: subscribed } }));
    await context.route('**/api/notifications/push/subscribe', route => {
      subscribeAttempts++;
      subscribed = true;
      return route.fulfill({ json: { success: true } });
    });
    await context.route('**/api/notifications/push/unsubscribe', route => {
      expect(route.request().postDataJSON().endpoint).toBe('https://push.example.test/audit-native-endpoint');
      unsubscribeAttempts++;
      subscribed = false;
      return route.fulfill({ json: { success: true } });
    });
    await context.route('**/api/notifications/read-all', route => route.fulfill({ json: { updated_count: 0 } }));
    await context.route('**/api/notifications?*', route => route.fulfill({ json: { items: [], total: 0, unread_count: 0, limit: 20, page: 1, pages: 0 } }));
    await page.goto('/profile/notifications');
    await page.locator('main').getByRole('button', { name: 'Настройки', exact: true }).click();
    const disable = page.getByRole('button', { name: 'Отключить уведомления', exact: true });
    await expect(disable).toBeVisible();
    await page.waitForLoadState('networkidle');
    const initialSubscribeAttempts = subscribeAttempts;
    expect(initialSubscribeAttempts).toBe(1);
    await disable.click();
    if (mode !== 'already-removed') {
      await expect(page.getByText('Не удалось изменить подписку. Попробуйте ещё раз.', { exact: true })).toBeVisible();
      await expect(disable).toBeVisible();
      expect(subscribed).toBe(false);
      expect(await page.evaluate(() => localStorage.getItem('grocery_push_pending_unsubscribe'))).toBe('https://push.example.test/audit-native-endpoint');
      await page.reload();
      await page.locator('main').getByRole('button', { name: 'Настройки', exact: true }).click();
      await expect(disable).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(subscribeAttempts).toBe(initialSubscribeAttempts);
      expect(subscribed).toBe(false);
      await page.evaluate(() => { (window as Window & { __auditNativeUnsubscribeMode?: string }).__auditNativeUnsubscribeMode = 'success'; });
      await disable.click();
    }
    await expect(page.getByText('Уведомления отключены на этом устройстве.', { exact: true })).toBeVisible();
    await expect(disable).toHaveCount(0);
    expect(await page.evaluate(async () => await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription())).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('grocery_push_pending_unsubscribe'))).toBeNull();
    expect(subscribed).toBe(false);
    expect(subscribeAttempts).toBe(initialSubscribeAttempts);
    expect(unsubscribeAttempts).toBe(mode === 'already-removed' ? 1 : 2);
    if (mode === 'throw') expect(consoleErrors.errors).toHaveLength(1);
    expect(consoleErrors.errors.filter(message => !message.includes('Audit browser unsubscribe failure'))).toEqual([]);
  });
}
