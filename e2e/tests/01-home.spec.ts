import { test, expect } from '../helpers/test-base';

test.describe('1. Homepage & Layout Checks', () => {
  test('renders header, navigation, catalog categories, and banners', async ({ page, consoleErrors, isMobile }) => {
    if (isMobile) {
      const authPage = await page.context().newPage();
      await authPage.goto('/login?mode=form&next=/');
      await authPage.getByLabel('Номер телефона', { exact: true }).fill('+79990000003');
      await authPage.getByLabel('Пароль', { exact: true }).fill('StrongPassword123');
      await authPage.locator('button[type="submit"]:visible').click();
      await authPage.waitForURL((url) => url.pathname === '/');
      await authPage.waitForLoadState('networkidle');
      await authPage.close();
    }
    await page.goto('/');

    // Check main header
    await expect(page.getByRole('banner')).toBeVisible();

    // Check logo or brand text
    const header = page.getByRole('banner');
    const brandOrLogo = header.getByRole('link', { name: 'Победа', exact: true });
    await expect(brandOrLogo).toBeVisible();
    await expect(brandOrLogo).toHaveAttribute('href', '/');
    await expect(page.getByRole('heading', { name: 'Популярные категории', exact: true })).toBeVisible();

    // Check catalog or categories link
    const catalogLink = page.locator('a[href*="/catalog"]:visible, button:has-text("Каталог"):visible').first();
    await expect(catalogLink).toBeVisible();

    // Check search input
    const searchInput = header.getByRole('textbox', { name: 'Поиск товаров' });
    await expect(searchInput).toBeVisible();

    // Ensure no unexpected fatal console errors
    expect(consoleErrors.errors.length).toBe(0);
  });
});
