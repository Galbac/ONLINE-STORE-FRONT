import { test, expect } from '../helpers/test-base';

test.describe('2. Authentication Flow', () => {
  test('restores a cookie session on a direct profile link after access token expiration', async ({ page }) => {
    await page.goto('/login?mode=form&next=/profile');
    await page.getByRole('textbox', { name: 'Номер телефона', exact: true }).fill('+79990000003');
    await page.getByLabel('Пароль', { exact: true }).fill('StrongPassword123');
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await page.waitForURL(url => url.pathname === '/profile');
    await expect(page.getByRole('heading', { name: 'Мой профиль', exact: true })).toBeVisible();
    const refreshCookie = (await page.context().cookies()).find(cookie => cookie.name === 'grocery_refresh_token');
    expect(refreshCookie?.httpOnly).toBe(true);
    await page.evaluate(() => {
      localStorage.removeItem('access_token');
      sessionStorage.removeItem('access_token');
      document.cookie = 'access_token=; path=/; max-age=0';
    });
    const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/session/refresh');
    await page.goto('/profile');
    expect((await refreshed).status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'Мой профиль', exact: true })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/profile');
  });

  test('logs in with valid phone and password, updates UI, and allows profile access', async ({ page }) => {
    // Navigate to login page
    await page.goto('/login?mode=form');

    // Fill credentials
    const loginInput = page.getByRole('textbox', { name: 'Номер телефона', exact: true });
    await expect(loginInput).toHaveCount(1);
    await expect(loginInput).toBeVisible();
    await loginInput.fill('+79990000003');

    const passwordInput = page.getByLabel('Пароль', { exact: true });
    await expect(passwordInput).toBeVisible();
    await passwordInput.fill('StrongPassword123');

    // Submit form
    const submitBtn = page.getByRole('button', { name: 'Войти', exact: true });
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();

    // Verify navigation or redirect to home or profile
    await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 10000 });

    // Check that profile page is accessible
    await page.goto('/profile');
    await expect(page.getByRole('heading', { name: 'Мой профиль', exact: true })).toBeVisible();
  });

  test('shows error message on invalid credentials', async ({ page }) => {
    await page.goto('/login?mode=form');

    const loginInput = page.getByRole('textbox', { name: 'Номер телефона', exact: true });
    await expect(loginInput).toHaveCount(1);
    await loginInput.fill('+79990000003');

    const passwordInput = page.getByLabel('Пароль', { exact: true });
    await passwordInput.fill('WrongPassword999');
    expect((await loginInput.inputValue()).replace(/\D/g, '')).toBe('79990000003');

    const submitBtn = page.getByRole('button', { name: 'Войти', exact: true });
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/session/login'),
      submitBtn.click(),
    ]);
    expect(response.status()).toBe(401);

    // Error alert should appear
    const alertBox = page.getByText('Неверный логин или пароль', { exact: false }).first();
    await expect(alertBox).toBeVisible({ timeout: 5000 });
  });
});
