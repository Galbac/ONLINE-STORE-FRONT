import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('legal documents wrap maximum-length text and show empty content without stale sections', async ({ page, context, consoleErrors }, testInfo) => {
  test.setTimeout(150000);
  await context.addInitScript(() => localStorage.setItem('pobeda_cookie_consent', 'accepted'));
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const headers = { Authorization: `Bearer ${(await login.json()).access_token}` };
  type Snapshot = { title: string; description: string | null; content_html: string; is_active: boolean };
  const originals = new Map<string, Snapshot>();
  try {
    for (const slug of ['offer', 'privacy', 'personal-data-consent', 'cookies']) {
      const original = await page.request.get(`/api/admin/legal-documents/${slug}`, { headers });
      expect(original.status()).toBe(200);
      originals.set(slug, await original.json());
      for (const mode of ['long', 'empty'] as const) {
        const content = mode === 'long' ? `<h2>${'C'.repeat(255)}</h2><p>${'D'.repeat(5000)}</p>` : '';
        const title = mode === 'long' ? 'A'.repeat(255) : 'Пустой документ';
        const description = mode === 'long' ? 'B'.repeat(500) : null;
        const saved = await page.request.patch(`/api/admin/legal-documents/${slug}`, {
          headers, data: { title, description, content_html: content, is_active: true },
        });
        expect(saved.status()).toBe(200);
        expect((await saved.json()).content_html).toBe(content);
        for (const width of [390, 768, 1440]) {
          await page.setViewportSize({ width, height: 1000 });
          await page.goto(`/${slug}`);
          await page.waitForLoadState('networkidle');
          const article = page.locator('article');
          await expect(article.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
          if (mode === 'long') {
            await expect(article.getByRole('heading', { level: 2, name: 'C'.repeat(255), exact: true })).toBeVisible();
            await expect(article.getByText('D'.repeat(5000), { exact: true })).toBeVisible();
            await expect(article.getByText('B'.repeat(500), { exact: true })).toBeVisible();
          } else {
            await expect(article.getByText('Текст документа пока недоступен.', { exact: true })).toBeVisible();
            await expect(article.getByRole('heading', { level: 2 })).toHaveCount(0);
          }
          const overflowingBlocks = await article.locator('h1, h2, p').evaluateAll(elements => elements
            .filter(element => element.getClientRects().length > 0 && element.scrollWidth > element.clientWidth + 1)
            .map(element => ({ tag: element.tagName, width: element.clientWidth, scrollWidth: element.scrollWidth })));
          expect(overflowingBlocks).toEqual([]);
          const box = await article.boundingBox();
          expect(box).not.toBeNull();
          expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
          const screenshot = await page.screenshot({ path: testInfo.outputPath(`${slug}-${mode}-${width}.png`), fullPage: true, scale: 'css' });
          expect(screenshot.readUInt32BE(16)).toBeLessThanOrEqual(width + 1);
        }
      }
    }
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    for (const [slug, { title, description, content_html, is_active }] of originals) {
      expect((await page.request.patch(`/api/admin/legal-documents/${slug}`, {
        headers, data: { title, description, content_html, is_active },
      })).status()).toBe(200);
    }
  }
});
