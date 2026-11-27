import { test, expect } from '../helpers/test-base';
import { serializeJsonLd } from '../../src/widgets/product/lib/serializeJsonLd';

test('product structured data preserves text without creating executable HTML', async ({ page, consoleErrors }) => {
  const data = { name: '</script><script>window.__groceryAuditMarker = true</script>', description: '<img src=x onerror="window.__groceryAuditMarker = true">', text: 'Молоко < 5% & > 0' };
  await page.setContent(`<script id="product-jsonld" type="application/ld+json">${serializeJsonLd(data)}</script>`);
  expect(await page.evaluate(() => '__groceryAuditMarker' in window)).toBe(false);
  expect(await page.locator('script').count()).toBe(1);
  expect(await page.locator('img').count()).toBe(0);
  expect(JSON.parse(await page.locator('#product-jsonld').textContent() || '')).toEqual(data);
  expect(consoleErrors.errors).toEqual([]);
});
