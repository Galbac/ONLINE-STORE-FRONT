import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block', timezoneId: 'Pacific/Honolulu' });

test('footer uses shop hours when branch hours are absent and its schedule dialog supports keyboard and small viewports', async ({ page, context, baseURL }) => {
  await page.clock.setFixedTime(new Date('2026-11-28T23:30:00Z'));
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token;
  const response = await (await page.request.get('/api/delivery/pickup-points')).json();
  const store = { ...response.items[0], working_hours: null };
  const original = await (await page.request.get('/api/settings')).json();
  const names = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
  const settings = { ...original, working_hours: 'Ежедневно 08:00–22:00', is_open_now: false,
    current_status_text: 'Закрыто до 08:00', maintenance_mode: false,
    schedule: names.map((day_name, i) => ({ day: i + 1, day_name, is_day_off: false, open_time: '08:00', close_time: '22:00' })),
  };
  await context.addCookies([
    { name: 'access_token', value: token, url: new URL(baseURL!).origin },
    { name: 'current_store_id', value: String(store.id), url: new URL(baseURL!).origin },
  ]);
  await context.addInitScript(({ token, store }) => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, { token, store });
  await context.route('**/api/settings?*', route => route.fulfill({ json: settings }));
  await context.route('**/api/delivery/pickup-points*', route => route.fulfill({ json: {
    ...response, items: response.items.map((item: { id: number }) => item.id === store.id ? store : item),
  } }));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'График работы', exact: true });
  await expect(trigger).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('footer').getByText('График работы не указан', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('banner').getByTitle(settings.working_hours, { exact: true })).toHaveText(settings.working_hours);
  await trigger.focus();
  const previousOverflow = await page.evaluate(() => document.body.style.overflow);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Режим работы магазина', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Закрыть график работы', exact: true })).toBeFocused();
  await expect(dialog.getByText('Сегодня', { exact: true }).locator('..')).toContainText('Воскресенье');
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Понятно', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Закрыть график работы', exact: true })).toBeFocused();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 700 });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe(previousOverflow);
});
