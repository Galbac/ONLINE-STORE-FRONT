import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('legal pages and their print headers show current public store and operator details', async ({ page, context, consoleErrors }) => {
  test.setTimeout(90000);
  await context.addInitScript(() => localStorage.setItem('pobeda_cookie_consent', 'accepted'));
  for (const slug of ['offer', 'privacy', 'personal-data-consent', 'cookies']) {
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      const response = await page.request.get('/api/settings');
      expect(response.status()).toBe(200);
      const settings = await response.json();
      for (const field of ['shop_name', 'legal_name', 'inn', 'ogrn', 'address']) expect(settings[field]).toBeTruthy();
      await page.goto(`/${slug}`, { waitUntil: 'networkidle' });
      const footer = page.getByRole('article').locator('footer');
      await expect(footer).toHaveCount(1);
      await expect(footer.getByText(settings.legal_name, { exact: true })).toBeVisible();
      await expect(footer).toContainText(settings.inn);
      await expect(footer).toContainText(settings.ogrn);
      await expect(footer.getByText(settings.address, { exact: true })).toBeVisible();
      await expect(page.getByRole('article').getByText(`Магазин «${settings.shop_name}»`, { exact: true })).toBeVisible();
      const printHeader = page.locator('main:visible div.hidden.print\\:block');
      await expect(printHeader).toContainText(`Официальный документ сервиса доставки «${settings.shop_name}»`);
      for (const field of ['legal_name', 'inn', 'ogrn']) await expect(printHeader).toContainText(settings[field]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await page.waitForLoadState('networkidle');
      if (width === 1440) {
        const nextSlug = slug === 'privacy' ? 'cookies' : 'privacy';
        const next = await page.request.get(`/api/legal-documents/${nextSlug}`);
        expect(next.status()).toBe(200);
        await page.getByRole('navigation', { name: 'Юридические документы' }).locator('a[href="/' + nextSlug + '"]').click();
        await page.waitForURL(`**/${nextSlug}`);
        await expect(page.getByRole('heading', { level: 1, name: (await next.json()).title, exact: true })).toBeVisible();
        await page.waitForLoadState('networkidle');
      }
    }
  }
  expect(consoleErrors.errors).toEqual([]);
});
