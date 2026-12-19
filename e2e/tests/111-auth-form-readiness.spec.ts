import { expect, test } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const [url, fields] of [
  ['/admin/login?next=/admin/staff/create', ['[name=login]', '[name=password]', '[type=checkbox]']],
  ['/forgot-password', ['#forgot-password-login']],
  ['/reset-password?token=inactive', ['#reset-password', '#reset-passwordConfirm']],
] as const) {
  test(`${url} preserves input when application scripts arrive late`, async ({ page, context, consoleErrors }) => {
    let release!: () => void;
    const scripts = new Promise<void>(resolve => { release = resolve; });
    await context.route('**/_next/static/chunks/**', async route => {
      await scripts;
      await route.continue();
    });
    try {
      await page.goto(url, { waitUntil: 'commit' });
      const form = page.locator('form').filter({ has: page.locator(fields[0]) }).first();
      const submit = form.locator('button[type=submit]');
      for (const selector of fields) await expect(form.locator(selector)).toBeDisabled();
      await expect(submit).toBeDisabled();
      release();
      for (const selector of fields) {
        const field = form.locator(selector);
        await expect(field).toBeEnabled();
        if (selector === '[type=checkbox]') await field.check();
        else await field.fill(selector.includes('login') ? 'ready@example.com' : 'ReadyPassword123');
      }
      await page.waitForLoadState('networkidle');
      await expect(submit).toBeEnabled();
      for (const selector of fields) {
        const field = form.locator(selector);
        if (selector === '[type=checkbox]') await expect(field).toBeChecked();
        else await expect(field).toHaveValue(selector.includes('login') ? 'ready@example.com' : 'ReadyPassword123');
      }
      expect(consoleErrors.errors).toEqual([]);
    } finally {
      release();
      await context.unroute('**/_next/static/chunks/**');
    }
  });
}
