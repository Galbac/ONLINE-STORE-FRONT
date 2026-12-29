import { test, expect } from '../helpers/test-base';

test('mobile legal tabs keep the current document visible on direct links and navigation', async ({ page, consoleErrors }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const tabs = page.locator('[data-legal-document-tabs]:visible');
  const active = tabs.locator('a[aria-current="page"]');
  const currentIsVisible = () => active.evaluate(element => {
    const item = element.getBoundingClientRect();
    const container = element.closest('[data-legal-document-tabs]')!.getBoundingClientRect();
    return item.left >= container.left - 1 && item.right <= container.right + 1;
  });
  for (const path of ['/offer', '/personal-data-consent', '/cookies', '/privacy']) {
    await page.goto(path, { waitUntil: 'networkidle' });
    await expect(active).toHaveAttribute('href', path);
    await expect.poll(currentIsVisible, { message: path }).toBe(true);
  }
  const heading = page.locator('article h1:visible');
  await expect(heading).toContainText('Политика конфиденциальности');
  expect(await heading.evaluate(element => {
    const text = element.firstChild!;
    const range = document.createRange();
    range.setStart(text, text.textContent!.indexOf('конфиденциальности'));
    range.setEnd(text, text.textContent!.length);
    return range.getClientRects().length;
  })).toBe(1);
  const cookies = tabs.locator('a[href="/cookies"]');
  await cookies.scrollIntoViewIfNeeded();
  await cookies.click();
  await expect(page).toHaveURL(/\/cookies$/);
  await expect(active).toHaveAttribute('href', '/cookies');
  await expect.poll(currentIsVisible).toBe(true);
  await page.goBack();
  await expect(active).toHaveAttribute('href', '/privacy');
  await expect.poll(currentIsVisible).toBe(true);
  expect(consoleErrors.errors).toEqual([]);
});
