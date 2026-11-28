import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('OTP supports Enter submission and ordinary editing shortcuts without losing the draft', async ({ page, context, consoleErrors }, testInfo) => {
  test.setTimeout(60_000);
  const suffix = Date.now();
  const email = `otp-keyboard-${suffix}@example.com`;
  await context.addInitScript(({ email, suffix }) => {
    sessionStorage.setItem('grocery_reg_draft', JSON.stringify({ name: 'OTP keyboard audit', email, phone: '+7998'+String(suffix).slice(-7), password: 'StrongPassword123', agreement: true, marketingConsent: false }));
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
  }, { email, suffix });
  for (const width of [390, 768, 1440]) {
    await page.goto('/register/verify');
    await page.setViewportSize({ width, height: 1000 });
    const digits = page.locator('main:visible input[inputmode=numeric]');
    await expect(digits).toHaveCount(4);
    for (let i=0; i<4; i++) await digits.nth(i).fill(String(i+1));
    const submitted = page.waitForResponse(response => new URL(response.url()).pathname === '/api/session/register' && response.request().method() === 'POST', { timeout: 7000 });
    await digits.last().press('Enter');
    const response = await submitted;
    // No code was requested for this owned email, so the real API must reject it.
    expect(response.status()).toBe(400);
    const detail = (await response.json()).detail as string;
    expect(detail).toMatch(/Срок действия кода.*истёк|код не был запрошен/);
    await expect(page.locator('main:visible').getByText(detail, { exact: true })).toBeVisible();
    expect(await digits.evaluateAll(inputs => inputs.map(input => (input as HTMLInputElement).value).join(''))).toBe('1234');
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('grocery_reg_draft')!).email)).toBe(email);
    await digits.first().press('ControlOrMeta+A');
    expect(await digits.first().evaluate(input => ({ start: (input as HTMLInputElement).selectionStart, end: (input as HTMLInputElement).selectionEnd }))).toEqual({ start: 0, end: 1 });
    // Native clipboard integration depends on OS/browser; verify its keydown isn't cancelled.
    for (const modifier of ['ctrlKey', 'metaKey']) {
      expect(await digits.first().evaluate((input, modifier) => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', [modifier]: true, bubbles: true, cancelable: true })), modifier)).toBe(true);
    }
    await digits.first().fill('x');
    await expect(digits.first()).toHaveValue('');
    await digits.nth(1).fill('');
    await digits.nth(1).press('Backspace');
    await expect(digits.first()).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('otp-keyboard-'+width+'.png'), fullPage: true });
    await page.waitForLoadState('networkidle');
  }
  expect(consoleErrors.errors).toEqual([]);
});
