import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('OTP lifetime uses the API response, survives reload and updates after resend', async ({ page, context, consoleErrors }, testInfo) => {
  test.setTimeout(60_000);
  await context.addInitScript(() => {
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
  });
  let sent = 0;
  await context.route('**/api/auth/access-start', route => {
    sent++;
    return route.fulfill({ json: {
      challenge_id: String(sent).repeat(40), call_phone: null,
      expires_in: sent === 1 ? 90 : 42, resend_after_seconds: 60,
    } });
  });
  await page.clock.install({ time: new Date() });
  // Keep Next hydration and the header requests on a running clock.
  await page.goto('/register', { waitUntil: 'networkidle' });
  const form = page.locator('main:visible form');
  await form.getByRole('textbox', { name: 'Электронная почта' }).fill('otp-lifetime@example.com');
  await page.clock.pauseAt(new Date(Date.now() + 5000));
  await form.getByRole('button', { name: 'Получить код' }).click();
  await expect(form).toContainText('Код действует ещё 90 с');
  await form.getByRole('textbox', { name: 'Код подтверждения' }).fill('123456');
  await page.clock.fastForward(11_000);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(form).toContainText('Код действует ещё 79 с');
  await expect(form.getByRole('textbox', { name: 'Код подтверждения' })).toHaveValue('');
  await expect(form.getByRole('button', { name: 'Повторный запрос через 49 с' })).toBeDisabled();
  await page.clock.fastForward(50_000);
  await form.getByRole('button', { name: 'Запросить повторно' }).click();
  await expect(form).toContainText('Код действует ещё 42 с');
  await page.reload({ waitUntil: 'networkidle' });
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(form).toContainText('Код действует ещё 42 с');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('otp-lifetime-' + width + '.png'), fullPage: true });
  }
  await page.clock.fastForward(43_000);
  await expect(form).toContainText('Срок действия кода истёк');
  await expect(form.getByRole('button', { name: 'Продолжить' })).toBeDisabled();
  await expect(form.getByRole('button', { name: 'Повторный запрос через 17 с' })).toBeDisabled();
  await page.clock.fastForward(17_000);
  await expect(form.getByRole('button', { name: 'Запросить повторно' })).toBeEnabled();
  await page.reload();
  await expect(form.getByRole('textbox', { name: 'Электронная почта' })).toHaveValue('');
  expect(sent).toBe(2);
  expect(consoleErrors.errors).toEqual([]);
});
