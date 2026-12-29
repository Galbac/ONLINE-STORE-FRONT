import { openAdminSection } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const width of [390, 768, 1440]) {
  test(`admin schedule at ${width}px rejects reversed hours and persists a full day to public settings`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
    test.setTimeout(60_000);
    const login = await page.request.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
    expect(login.status()).toBe(200);
    const token = (await login.json()).access_token as string;
    const headers = { Authorization: `Bearer ${token}` };
    const initial = await page.request.get('/api/admin/settings', { headers });
    expect(initial.status()).toBe(200);
    const original = await initial.json();
    await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
    await context.addInitScript(token => {
      sessionStorage.setItem('admin_access_token', token);
      localStorage.setItem('pobeda_cookie_consent', 'accepted');
    }, token);
    await page.setViewportSize({ width, height: 1000 });
    try {
      await page.goto('/admin/settings');
      await page.waitForLoadState('networkidle');
      await openAdminSection(page, 'График работы');
      await page.getByRole('button', { name: 'Ежедневно 08:00–22:00' }).click();
      await page.getByLabel('Время открытия: Понедельник', { exact: true }).fill('20:00');
      await page.getByLabel('Время закрытия: Понедельник', { exact: true }).fill('08:00');
      await expect(page.getByLabel('Время закрытия: Понедельник', { exact: true })).toHaveValue('08:00');
      const patches: string[] = [];
      page.on('request', request => {
        if (new URL(request.url()).pathname === '/api/admin/settings' && request.method() === 'PATCH') patches.push(request.url());
      });
      await page.getByRole('button', { name: 'Сохранить', exact: false }).click();
      const error = 'Время закрытия должно быть позже времени открытия';
      const closing = page.getByLabel('Время закрытия: Понедельник', { exact: true });
      await expect(closing).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByRole('alert').filter({ hasText: error })).toBeVisible();
      expect(patches).toEqual([]);
      const schedule = original.schedule.map((day: { day: number }) => day.day === 1
        ? { ...day, is_day_off: false, open_time: '20:00', close_time: '08:00' } : day);
      const rejected = await page.request.patch('/api/admin/settings', { headers, data: { schedule } });
      expect(rejected.status()).toBe(400);
      expect((await rejected.json()).detail[0].msg).toBe(error);
      const unchanged = await page.request.get('/api/admin/settings', { headers });
      expect(unchanged.status()).toBe(200);
      expect((await unchanged.json()).schedule).toEqual(original.schedule);
      await page.screenshot({ path: testInfo.outputPath('rejected-hours.png'), fullPage: true });
      await page.getByRole('button', { name: 'Круглосуточно (24/7)', exact: false }).click();
      const saved = page.waitForResponse(response => new URL(response.url()).pathname === '/api/admin/settings' && response.request().method() === 'PATCH');
      await page.getByRole('button', { name: 'Сохранить', exact: false }).click();
      expect((await saved).status()).toBe(200);
      expect(patches).toHaveLength(1);
      await expect(page.locator('#store-save')).toBeDisabled();
      await expect(page.getByText('Общие настройки сохранены.', { exact: true })).toHaveCount(0);
      await page.reload();
      await page.waitForLoadState('networkidle');
      await openAdminSection(page, 'График работы');
      for (const day of original.schedule as { day_name: string }[]) {
        await expect(page.getByLabel(`Время открытия: ${day.day_name}`, { exact: true })).toHaveValue('00:00');
        await expect(page.getByLabel(`Время закрытия: ${day.day_name}`, { exact: true })).toHaveValue('24:00');
      }
      const publicSettings = await page.request.get('/api/settings');
      expect(publicSettings.status()).toBe(200);
      const current = await publicSettings.json();
      expect(current.schedule).toHaveLength(7);
      expect(current.schedule.every((day: { open_time: string; close_time: string }) => day.open_time === '00:00' && day.close_time === '24:00')).toBe(true);
      expect(current.is_open_now).toBe(!original.maintenance_mode);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath('saved-full-day.png'), fullPage: true });
    } finally {
      expect((await page.request.patch('/api/admin/settings', { headers, data: { schedule: original.schedule, working_hours: original.working_hours } })).status()).toBe(200);
    }
    expect(consoleErrors.errors).toEqual([]);
  });
}
