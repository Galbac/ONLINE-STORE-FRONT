import { test, expect } from '../helpers/test-base';

test.describe('Sanity & Homepage Exploration', () => {
  test('loads home page without fatal errors and has title/header', async ({ page }) => {
    const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBeLessThan(400);

    // Verify main landmarks
    await expect(page.locator('body')).toBeVisible();

    // Check page title
    await expect(page).toHaveTitle(/.+/);
  });
});
