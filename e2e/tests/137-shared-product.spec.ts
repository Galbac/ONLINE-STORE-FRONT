import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('a shared product can be opened in the app before mobile sign-in', async ({ page, isMobile }, testInfo) => {
  test.skip(!isMobile);
  await page.goto('/product/yogurt-grecheskiy?utm_source=share');
  await expect(page).toHaveURL(/\/login\?next=/);
  const link = page.getByRole('link', { name: 'Открыть в приложении' });
  await expect(link).toHaveAttribute('href', 'pobeda://store/product/yogurt-grecheskiy');
  await expect(link).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('shared-login.png') });
  await page.goto('/login?next=' + encodeURIComponent('/product/bad%2Fslug'));
  await expect(link).toHaveCount(0);
});

test('product card only links to the native app on mobile', async ({ customer, isMobile }, testInfo) => {
  const { page, storeId } = customer;
  const response = await page.request.get('/api/products?limit=1&store_id=' + storeId);
  expect(response.ok()).toBe(true);
  const { slug } = (await response.json()).items[0];
  await page.goto('/product/' + slug);
  await expect(page.locator('main[data-store-id]')).toBeVisible();
  const link = page.getByRole('link', { name: 'Открыть в приложении' });
  if (isMobile) {
    await expect(link).toHaveAttribute('href', 'pobeda://store/product/' + slug);
    await expect(link).toBeInViewport();
  } else {
    await expect(link).toHaveCount(0);
  }
  await page.screenshot({ path: testInfo.outputPath('shared-product.png') });
});
