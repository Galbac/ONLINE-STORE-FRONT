import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });
for (const state of ['default', 'connected', 'denied', 'unsupported'] as const) {
  test(`push status ${state} remains understandable and the delayed account check does not move notification tabs`, async ({ page, context, baseURL }, testInfo) => {
    const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
    expect(auth.status()).toBe(200);
    const token = (await auth.json()).access_token;
    await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
    await context.addInitScript(({ token, state }) => {
      localStorage.setItem('access_token', token);
      localStorage.setItem('pobeda_cookie_consent', 'accepted');
      localStorage.setItem('pwa_dismissed', String(Date.now()));
      const subscription = { endpoint: 'https://fcm.googleapis.com/wp/audit-layout', toJSON: () => ({ keys: { p256dh: 'audit-key', auth: 'audit-auth' } }) };
      const registration = { pushManager: { getSubscription: async () => state === 'connected' ? subscription : null } };
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => registration, register: async () => registration, ready: Promise.resolve(registration), addEventListener: () => {}, removeEventListener: () => {} } });
      Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: state === 'connected' ? 'granted' : state === 'denied' ? 'denied' : 'default' } });
      if (state === 'unsupported') Reflect.deleteProperty(window, 'PushManager');
      else Object.defineProperty(window, 'PushManager', { configurable: true, value: function PushManager() {} });
    }, { token, state });
    let release!: () => void;
    const ready = new Promise<void>(resolve => { release = resolve; });
    await context.route('**/api/notifications/push/status*', async route => { await ready; await route.fulfill({ json: { enabled: true, is_subscribed: state === 'connected' } }); });
    await context.route('**/api/notifications/push/subscribe', route => route.fulfill({ json: { success: true } }));
    await context.route('**/api/notifications/read-all', route => route.fulfill({ json: { updated_count: 0 } }));
    await context.route('**/api/notifications?*', route => route.fulfill({ json: { items: [], total: 0, unread_count: 0, limit: 20, page: 1, pages: 0 } }));
    await page.goto('/profile/notifications');
    await page.locator('main').getByRole('button', { name: 'Настройки', exact: true }).click();
    const card = page.locator('section[aria-labelledby=push-banner-heading]');
    const tabs = page.getByRole('tablist', { name: 'Фильтры уведомлений', exact: true });
    await expect(card).toBeVisible();
    await expect(tabs).toBeVisible();
    const before = await tabs.boundingBox();
    release();
    const headings = { default: 'Включите push-уведомления', connected: 'Push-уведомления включены', denied: 'Разрешите уведомления в браузере', unsupported: 'Push-уведомления недоступны' };
    await expect(card.getByRole('heading', { name: headings[state], exact: true })).toBeVisible();
    if (state === 'connected') {
      expect(Math.abs((await tabs.boundingBox())!.y - before!.y)).toBeLessThanOrEqual(1);
      let failed = true;
      await context.route('**/api/notifications/push/test', route => failed ? route.fulfill({ status: 503, json: { detail: 'Audit push unavailable' } }) : route.fulfill({ json: { success: true, sent_count: 1, failed_count: 0 } }));
      await card.getByRole('button', { name: 'Проверить уведомления', exact: true }).click();
      await expect(page.getByText('Не удалось отправить уведомление. Проверьте подключение.', { exact: true })).toBeVisible();
      failed = false;
      await card.getByRole('button', { name: 'Проверить уведомления', exact: true }).click();
      await expect(page.getByText('Проверочное уведомление отправлено. Посмотрите уведомления на устройстве.', { exact: true })).toBeVisible();
    } else if (state === 'denied' || state === 'unsupported') {
      await expect(card.getByRole('button', { name: /уведомлен/i })).toHaveCount(0);
      const sound = card.getByRole('button', { name: 'Включить звук в приложении', exact: true });
      await expect(sound).toBeEnabled();
      await sound.click();
      const disable = card.getByRole('button', { name: 'Выключить звук в приложении', exact: true });
      await expect(disable).toBeEnabled();
      expect(await page.evaluate(() => localStorage.getItem('grocery_notification_sound_enabled'))).toBe('true');
      await disable.click();
      await expect(sound).toBeEnabled();
      expect(await page.evaluate(() => localStorage.getItem('grocery_notification_sound_enabled'))).not.toBe('true');
    }
    await page.screenshot({ path: testInfo.outputPath(`notifications-push-${state}.png`), fullPage: true });
  });
}
