import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('OTP supports Enter submission and ordinary editing shortcuts without losing the draft', async ({ page, context, consoleErrors }, testInfo) => {
  test.setTimeout(60_000);
  await context.addInitScript(() => {
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  });
  await page.route('**/api/auth/access-start', route => route.fulfill({
    json: { challenge_id: 'a'.repeat(40), call_phone: null, expires_in: 300, resend_after_seconds: 60 },
  }));
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/register');
    const email = 'otp-keyboard-' + width + '@example.com';
    await page.getByRole('textbox', { name: 'Электронная почта' }).fill(email);
    await page.getByRole('button', { name: 'Получить код' }).click();
    const code = page.getByRole('textbox', { name: 'Код подтверждения', exact: true });
    await expect(code).toHaveCount(1);
    await code.fill('123456');
    await code.press('ControlOrMeta+A');
    expect(await code.evaluate(input => ({ start: (input as HTMLInputElement).selectionStart,
      end: (input as HTMLInputElement).selectionEnd }))).toEqual({ start: 0, end: 6 });
    for (const modifier of ['ctrlKey', 'metaKey']) {
      expect(await code.evaluate((input, modifier) => input.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'v', [modifier]: true, bubbles: true, cancelable: true,
      })), modifier)).toBe(true);
    }
    await code.fill('123 456');
    await expect(code).toHaveValue('123456');
    await code.fill('a12b3');
    await expect(code).toHaveValue('123');
    await code.press('Backspace');
    await expect(code).toHaveValue('12');
    await code.fill('123456');
    await expect(page.getByRole('main')).toContainText(email);
    expect(await page.evaluate(() => sessionStorage.getItem('grocery_pending_code'))).not.toContain('123456');
    const submitted = page.waitForResponse(response => new URL(response.url()).pathname === '/api/session/access-confirm'
      && response.request().method() === 'POST');
    await code.press('Enter');
    const response = await submitted;
    // This challenge was never issued by the API, so it must be rejected as expired.
    expect(response.status()).toBe(410);
    const detail = (await response.json()).detail;
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(detail);
    await expect(page.getByRole('textbox', { name: 'Электронная почта' })).toHaveValue(email);
    expect(await page.evaluate(() => sessionStorage.getItem('grocery_pending_code'))).toBeNull();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('otp-keyboard-'+width+'.png'), fullPage: true });
    await page.waitForLoadState('networkidle');
  }
  expect(consoleErrors.errors).toEqual([]);
});
