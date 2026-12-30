import { createECDH } from 'node:crypto';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });
const timeoutMessage = 'Подключение уведомлений заняло слишком много времени. Проверьте интернет и попробуйте снова.';

for (const stage of ['permission', 'register', 'ready', 'getSubscription', 'subscribe'] as const) {
  test(`a stalled native push ${stage} reports a timeout and can finish on retry without duplicate subscriptions`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
    const response = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
    expect(response.status()).toBe(200);
    const auth = await response.json() as { access_token: string; refresh_token: string };
    const storeResponse = await page.request.get('/api/delivery/pickup-points?only_active=true');
    expect(storeResponse.status()).toBe(200);
    const store = (await storeResponse.json()).items[0] as { id: number };
    let saved = 0, statusChecks = 0;
    const ecdh = createECDH('prime256v1');
    const publicKey = ecdh.generateKeys().toString('base64url');
    try {
      await context.addCookies([{ name: 'access_token', value: auth.access_token, url: new URL(baseURL!).origin }, { name: 'current_store_id', value: String(store.id), url: new URL(baseURL!).origin }]);
      await context.addInitScript(({ token, stage, store }) => {
        localStorage.setItem('access_token', token);
        localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
        localStorage.setItem('pobeda_cookie_consent', 'accepted');
        localStorage.setItem('pwa_dismissed', String(Date.now()));
        localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
        const controls = { reached: false, subscribeCount: 0, release: () => {} };
        const pending = new Promise<void>(resolve => { controls.release = resolve; });
        const subscription = { endpoint: 'https://fcm.googleapis.com/wp/audit-timeout', toJSON: () => ({ keys: { p256dh: 'audit-key', auth: 'audit-auth' } }) };
        let active: typeof subscription | null = null;
        let connecting = false;
        const registration = { pushManager: {
          getSubscription: async () => {
            if (stage === 'getSubscription' && connecting) { controls.reached = true; await pending; }
            return active;
          },
          subscribe: async () => { controls.subscribeCount++; if (stage === 'subscribe') { controls.reached = true; await pending; } active = subscription; return subscription; },
        } };
        Object.defineProperty(window, 'auditPushTimeout', { value: controls });
        Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {
          getRegistration: async () => registration,
          register: async () => { connecting = true; if (stage === 'register') { controls.reached = true; await pending; } return registration; },
          get ready() { if (stage === 'ready') { controls.reached = true; return pending.then(() => registration); } return Promise.resolve(registration); },
          addEventListener: () => {}, removeEventListener: () => {},
        } });
        const notifications = {
          permission: stage === 'permission' ? 'default' : 'granted',
          requestPermission: async () => {
            controls.reached = true;
            await pending;
            return (notifications.permission = 'granted');
          },
        };
        Object.defineProperty(window, 'Notification', { configurable: true, value: notifications });
        Object.defineProperty(window, 'PushManager', { configurable: true, value: function PushManager() {} });
      }, { token: auth.access_token, stage, store });
      await context.route('**/api/notifications/push/vapid-public-key', route => route.fulfill({ json: { public_key: publicKey } }));
      await context.route('**/api/notifications/push/subscribe', route => { saved++; return route.fulfill({ status: 201, json: { id: 99001, endpoint: 'https://fcm.googleapis.com/wp/audit-timeout', is_active: true, created_date: '2026-11-28T12:00:00+03:00' } }); });
      await context.route('**/api/notifications/push/status*', route => {
        statusChecks++;
        return route.fulfill({ json: { enabled: true, is_subscribed: saved > 0 } });
      });
      await context.route('**/api/notifications/read-all', route => route.fulfill({ json: { updated_count: 0 } }));
      await context.route('**/api/notifications?*', route => route.fulfill({ json: { items: [], total: 0, unread_count: 0, limit: 20, page: 1, pages: 0 } }));
      await page.clock.install();
      await page.goto('/profile/notifications');
      await page.locator('main').getByRole('button', { name: 'Настройки', exact: true }).click();
      await page.waitForLoadState('networkidle');
      const connect = page.locator('section[aria-labelledby="push-banner-heading"]').getByRole('button', {
        name: stage === 'permission' ? 'Включить уведомления' : 'Завершить подключение', exact: true,
      });
      await connect.click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { auditPushTimeout: { reached: boolean } }).auditPushTimeout.reached)).toBe(true);
      await page.clock.runFor(30_001);
      await expect(page.getByText(timeoutMessage, { exact: true })).toBeVisible();
      await expect(connect).toBeEnabled();
      await expect(page.getByRole('heading', { name: 'Push-уведомления включены', exact: true })).toHaveCount(0);
      expect(saved).toBe(0);
      await page.screenshot({ path: testInfo.outputPath('push-timeout-'+stage+'.png'), fullPage: true });
      await page.evaluate(() => (window as unknown as { auditPushTimeout: { release: () => void } }).auditPushTimeout.release());
      await connect.click();
      await expect(page.getByRole('button', { name: 'Проверить уведомления', exact: true })).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(saved).toBe(1);
      expect(statusChecks).toBe(1);
      expect(await page.evaluate(() => (window as unknown as { auditPushTimeout: { subscribeCount: number } }).auditPushTimeout.subscribeCount)).toBe(1);
      expect(consoleErrors.errors).toHaveLength(1);
      expect(consoleErrors.errors[0]).toContain('Push subscribe error:');
      expect(consoleErrors.errors[0]).toContain(timeoutMessage);
    } finally {
      await page.close();
      expect((await context.request.post('/api/auth/logout', { headers: { Authorization: `Bearer ${auth.access_token}` }, data: { refresh_token: auth.refresh_token } })).status()).toBe(200);
    }
  });
}
