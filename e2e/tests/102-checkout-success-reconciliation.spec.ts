import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const phase of ['settlement', 'cookieSession', 'detail401', 'refresh401', 'refresh503', 'order403', 'order404'] as const) {
  for (const width of [390, 768, 1440]) {
    test(`checkout success ${phase} at ${width}px uses current payment facts and authorization`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
      const login = await page.request.post(phase === 'cookieSession' ? '/api/session/login' : '/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
      expect(login.status()).toBe(200);
      const token = (await login.json()).access_token as string;
      const headers = { Authorization: `Bearer ${token}` };
      const list = await page.request.get('/api/profile/orders?limit=1', { headers });
      expect(list.status()).toBe(200);
      const id = (await list.json()).items[0].id as number;
      const detail = await page.request.get(`/api/orders/${id}`, { headers });
      expect(detail.status()).toBe(200);
      const original = await detail.json();
      const paymentId = 1020001;
      let settled = false, rejectRefresh = true, orderReads = 0, statusReads = 0;
      if (phase === 'cookieSession') {
        await context.clearCookies({ name: 'access_token' });
        expect((await context.cookies()).some(cookie => cookie.name === 'access_token')).toBe(false);
        expect((await context.cookies()).some(cookie => cookie.name === 'grocery_refresh_token' && cookie.httpOnly)).toBe(true);
      }
      if (phase !== 'cookieSession') await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
      await context.addInitScript(({ token, restoreAccess }) => {
        if (restoreAccess && !sessionStorage.getItem('success_auth_bootstrapped')) {
          localStorage.setItem('access_token', token);
          sessionStorage.setItem('success_auth_bootstrapped', 'true');
        }
        localStorage.setItem('pobeda_cookie_consent', 'accepted');
        localStorage.setItem('pwa_dismissed', String(Date.now()));
        localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
      }, { token, restoreAccess: phase !== 'cookieSession' });
      await page.route(`**/api/orders/${id}`, route => {
        orderReads++;
        const failure = phase === 'order403' ? 403 : phase === 'order404' ? 404
          : settled && rejectRefresh && phase === 'refresh401' ? 401
          : settled && rejectRefresh && phase === 'refresh503' ? 503 : null;
        return route.fulfill(failure ? { status: failure, json: { detail: 'Контрольная ошибка загрузки заказа' } } : { json: {
          ...original, status: settled ? 'new' : 'pending_payment', payment_status: settled ? 'paid' : 'waiting_for_capture', payment_method: 'online',
          payment: { ...original.payment, id: paymentId, amount: '5000', status: settled ? 'paid' : 'waiting_for_capture', provider: 'yookassa', payment_url: null },
        } });
      });
      await page.route(`**/api/orders/${id}/status`, route => {
        statusReads++;
        return route.fulfill({ json: { id, order_number: original.order_number,
          status: settled ? 'new' : 'pending_payment', payment_status: settled ? 'paid' : 'waiting_for_capture',
          payment_status_label: null, updated_at: original.updated_at } });
      });
      await page.route(`**/api/payments/${paymentId}`, route => {
        settled = true;
        return route.fulfill(phase === 'detail401' ? { status: 401, json: { detail: 'Сессия истекла' } } : { json: {
          id: paymentId, order_id: id, order_number: original.order_number, status: 'paid', amount: '5000', currency: 'RUB', provider: 'yookassa',
          payment_url: null, paid_at: original.updated_at, created_at: original.created_at, updated_at: original.updated_at,
        } });
      });
      await page.setViewportSize({ width, height: 1000 });
      const target = `/checkout/success?order_id=${id}&payment_id=${paymentId}`;
      await page.goto(target);
      if (phase === 'detail401' || phase === 'refresh401') {
        await page.waitForURL(url => url.pathname === '/login');
        await page.waitForLoadState('networkidle');
        await expect(page.locator('main')).toBeVisible();
        expect(new URL(page.url()).searchParams.get('next')).toBe(target);
        await expect.poll(() => page.evaluate(() => localStorage.getItem('access_token') === null)).toBe(true);
        expect((await context.cookies()).some(cookie => cookie.name === 'access_token')).toBe(false);
        await expect(page.getByRole('heading', { name: 'Заказ успешно оформлен!', exact: true })).toHaveCount(0);
      } else if (phase === 'order403' || phase === 'order404' || phase === 'refresh503') {
        await expect(page.getByRole('heading', { name: 'Не удалось загрузить заказ', exact: true })).toBeVisible();
        await expect(page.locator('main').getByText('Оплачен', { exact: true })).toHaveCount(0);
        if (phase === 'refresh503') {
          rejectRefresh = false;
          await page.waitForLoadState('networkidle');
          await page.getByRole('button', { name: 'Повторить загрузку', exact: true }).click();
          await expect(page.getByRole('heading', { name: 'Заказ успешно оформлен!', exact: true })).toBeVisible();
          await expect(page.locator('main').getByText('Оплачен', { exact: true })).toBeVisible();
        }
      } else {
        await expect(page.getByRole('heading', { name: 'Заказ успешно оформлен!', exact: true })).toBeVisible();
        await expect(page.locator('main').getByText('Оплачен', { exact: true })).toBeVisible();
        await expect(page.locator('main')).not.toContainText('Средства зарезервированы');
        expect(orderReads).toBe(2);
        expect(statusReads).toBe(2);
      }
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: testInfo.outputPath(`success-${phase}-${width}.png`), fullPage: true });
      expect(consoleErrors.errors).toEqual([]);
    });
  }
}
