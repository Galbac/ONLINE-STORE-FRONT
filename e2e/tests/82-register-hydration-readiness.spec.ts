import { test, expect } from '../helpers/test-base';

test('registration accepts input only after its handlers and restored draft are ready', async ({ page, context, consoleErrors }) => {
  const response = await page.request.get('/register');
  expect(response.status()).toBe(200);
  const inputs = (await response.text()).match(/<input\b[^>]*>/g) ?? [];
  const registrationInputs = inputs.filter(tag => /\b(?:id="(?:register-user-[^"]+|reg-agreement|reg-marketing)")/.test(tag));
  expect(registrationInputs).toHaveLength(7);
  for (const input of registrationInputs) expect(input).toMatch(/\bdisabled(?:=|\s|>)/);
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
    await expect(form.locator('[name=name]')).toBeDisabled();
    release();
    await expect(form.locator('[name=name]')).toBeEnabled();
    await form.locator('[name=name]').fill('Early input survives');
    await form.locator('[name=email]').fill('hydration-audit@example.com');
    await form.locator('[name=phone]').fill('+79948006789');
    await page.waitForLoadState('networkidle');
    await expect(form.locator('[name=name]')).toHaveValue('Early input survives');
    await expect(form.locator('[name=email]')).toHaveValue('hydration-audit@example.com');
    await expect(form.locator('[name=phone]')).toHaveValue('+7 (994) 800-67-89');
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    release();
    await context.unroute('**/_next/static/chunks/**');
  }
});
