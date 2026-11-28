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
  await context.route('**/api/auth/register/send-otp', route => {
    sent++;
    return route.fulfill({ json: { email: 'otp-lifetime@example.com', message: 'Код отправлен', expires_in: sent === 1 ? 90 : 42, cooldown_seconds: 60 } });
  });
  await page.clock.install();
  await page.goto('/register');
  const form = page.locator('main:visible form');
  await form.locator('[name=name]').fill('OTP lifetime audit');
  const phone = form.locator('[name=phone]');
  await phone.fill('+79948006789');
  for (const [name, value] of Object.entries({ email: 'otp-lifetime@example.com', password: 'StrongPassword123', confirmPassword: 'StrongPassword123' })) await form.locator('[name='+name+']').fill(value);
  await form.locator('#reg-agreement').check();
  await form.locator('button[type=submit]').click();
  await page.waitForURL('**/register/verify');
  await expect(page.locator('main:visible').getByText('Срок действия кода: 90 сек. с момента отправки.', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('grocery_reg_draft')!).otpExpiresIn)).toBe(90);
  await page.waitForLoadState('networkidle');
  await page.reload();
  await expect(page.locator('main:visible').getByText('Срок действия кода: 90 сек. с момента отправки.', { exact: true })).toBeVisible();
  await page.clock.runFor(61_000);
  await page.getByRole('button', { name: 'Отправить код ещё раз', exact: true }).click();
  await expect(page.locator('main:visible').getByText('Срок действия кода: 42 сек. с момента отправки.', { exact: true })).toBeVisible();
  expect(sent).toBe(2);
  await page.waitForLoadState('networkidle');
  await page.reload();
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(page.locator('main:visible').getByText('Срок действия кода: 42 сек. с момента отправки.', { exact: true })).toBeVisible();
    await expect(page.locator('main:visible')).not.toContainText('10 минут');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('otp-lifetime-'+width+'.png'), fullPage: true });
  }
  expect(consoleErrors.errors).toEqual([]);
});
