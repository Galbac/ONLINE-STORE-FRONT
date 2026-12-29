import { test, expect } from '../helpers/test-base';

test('registration accepts input only after its handlers and registration methods are ready', async ({ page, context, consoleErrors }) => {
  const response = await page.request.get('/register');
  expect(response.status()).toBe(200);
  await context.addInitScript(() => {
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
  });
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await context.route('**/_next/static/chunks/**', async route => { await pending; await route.continue(); });
  try {
    await page.goto('/register', { waitUntil: 'commit' });
    const form = page.locator('main:visible form');
    await expect(page.getByRole('main')).toContainText('Загрузка…');
    await expect(form).toHaveCount(0);
    release();
    const email = form.getByRole('textbox', { name: 'Электронная почта' });
    await expect(email).toBeEnabled();
    await email.fill('hydration-audit@example.com');
    await page.waitForLoadState('networkidle');
    await expect(email).toHaveValue('hydration-audit@example.com');
    await expect(form.getByRole('button', { name: 'Получить код' })).toBeEnabled();
    await expect(form.locator('input[type=password]')).toHaveCount(0);
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    release();
    await context.unroute('**/_next/static/chunks/**');
  }
});
