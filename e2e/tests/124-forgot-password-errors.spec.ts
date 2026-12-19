import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('forgot password shows the field and the actual cause of an invalid email domain', async ({ page, consoleErrors }, testInfo) => {
  await page.goto('/forgot-password');
  const login = page.locator('#forgot-password-login');
  await login.fill('shopper@local');
  const waitForSubmit = () => page.waitForResponse(response =>
    response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/auth/forgot-password',
  );
  const request = waitForSubmit();
  await login.press('Enter');
  const response = await request;
  expect(response.status()).toBe(400);
  const body = await response.json();
  expect(body.detail[0].loc).toEqual(['body', 'login']);
  const alert = page.locator('form').getByRole('alert');
  await expect(alert).toContainText('домен');
  await expect(alert).toHaveText(body.message);
  expect(body.message).toMatch(/Поле «Email или номер телефона»/);
  await expect(login).toHaveValue('shopper@local');
  await expect(page.locator('form button[type=submit]')).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('forgot-domain.png') });
  await login.fill('shopper-qa-' + testInfo.workerIndex + '@example.com');
  const retry = waitForSubmit();
  await login.press('Enter');
  expect((await retry).status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Инструкция отправлена' })).toBeVisible();
  await expect(alert).toHaveCount(0);
  expect(consoleErrors.errors).toEqual([]);
});
