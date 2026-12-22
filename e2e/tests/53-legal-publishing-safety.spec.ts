import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('all legal documents publish saved content safely, reload and respect visibility', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(150000);
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token: string = (await login.json()).access_token;
  const headers = { Authorization: `Bearer ${token}` };
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
  const slugs = ['offer', 'privacy', 'personal-data-consent', 'cookies'];
  type Snapshot = { slug: string; title: string; description: string | null; content_html: string; is_active: boolean };
  const originals: Snapshot[] = [];
  for (const slug of slugs) {
    const response = await page.request.get(`/api/admin/legal-documents/${slug}`, { headers });
    expect(response.status()).toBe(200);
    originals.push(await response.json());
  }
  const publicPage = await context.newPage(), publicErrors: string[] = [];
  publicPage.on('pageerror', error => publicErrors.push(error.message));
  const save = async (slug: string) => {
    const saved = page.waitForResponse(r => new URL(r.url()).pathname === `/api/admin/legal-documents/${slug}` && r.request().method() === 'PATCH');
    await page.getByRole('button', { name: 'Сохранить документ', exact: true }).first().click();
    const response = await saved;
    expect(response.status()).toBe(200);
    const doc: Snapshot = await response.json();
    expect(doc.content_html).not.toMatch(/onload=|onerror=|javascript:/i);
    await expect(page.getByRole('button', { name: 'Сохранить документ', exact: true }).first()).toBeDisabled();
    await expect(page.getByText('Документ сохранён.', { exact: true })).toHaveCount(0);
    return doc;
  };
  try {
    for (const [index, original] of originals.entries()) {
      const marker = `LEGAL ${Date.now()} ${original.slug}`;
      await page.setViewportSize({ width: [390, 768, 1440][index % 3]!, height: 1000 });
      await page.goto('/admin/legal-documents');
      await page.waitForLoadState('networkidle');
      const tabs = page.locator('main nav');
      const tab = tabs.locator('button').filter({ has: page.getByText(original.title, { exact: true }) });
      await tab.click();
      await expect(page.getByRole('textbox', { name: 'URL документа', exact: true })).toHaveValue(`/${original.slug}`);
      await page.getByRole('textbox', { name: 'Название документа', exact: true }).fill(marker);
      await page.getByRole('textbox', { name: 'Краткое описание документа', exact: true }).fill(`Описание ${marker}`);
      if (index === 0) {
        const editor = page.locator('[contenteditable=true]');
        await editor.focus();
        await editor.evaluate(element => {
          const clipboard = new DataTransfer();
          clipboard.setData('text/html', '<p>Вставка безопасна</p><img src="/favicon.svg" onload="window.__auditLegalHtmlExecuted=true">');
          element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }));
        });
        await expect(editor).toContainText('Вставка безопасна');
        expect(await editor.locator('[onload]').count()).toBe(0);
      }
      await page.getByRole('button', { name: 'HTML', exact: true }).click();
      await page.getByPlaceholder('HTML-код документа...').fill(`<h2>${marker}</h2><p><strong>Условия сохранены</strong></p><img src="/favicon.svg" onload="window.__auditLegalHtmlExecuted=true"><a href="javascript:window.__auditLegalHtmlExecuted=true">Небезопасная ссылка</a>`);
      await page.getByRole('checkbox', { name: 'Отображать документ на сайте (активен)', exact: true }).check();
      await page.getByRole('button', { name: 'Предпросмотр', exact: true }).click();
      await expect(page.locator('h2:visible').filter({ hasText: marker })).toBeVisible();
      expect(await page.locator('main [onload], main [onerror], main a[href^="javascript:"]').count()).toBe(0);
      expect(await page.evaluate(() => Boolean((window as Window & { __auditLegalHtmlExecuted?: boolean }).__auditLegalHtmlExecuted))).toBe(false);
      const updated = await save(original.slug);
      expect(updated.title).toBe(marker);
      expect(updated.content_html).toContain('<strong>Условия сохранены</strong>');
      for (const width of [390, 768, 1440]) {
        await publicPage.setViewportSize({ width, height: 1000 });
        await publicPage.goto(`/${original.slug}`);
        await expect(publicPage.getByRole('heading', { level: 1, name: marker, exact: true })).toBeVisible();
        await expect(publicPage.getByText(`Описание ${marker}`, { exact: true })).toBeVisible();
        await expect(publicPage.locator('strong').filter({ hasText: 'Условия сохранены' })).toBeVisible();
        expect(await publicPage.locator('[onload], [onerror], a[href^="javascript:"]').count()).toBe(0);
        expect(await publicPage.evaluate(() => Boolean((window as Window & { __auditLegalHtmlExecuted?: boolean }).__auditLegalHtmlExecuted))).toBe(false);
        expect(await publicPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await publicPage.screenshot({ path: testInfo.outputPath(`${original.slug}-${width}.png`), fullPage: true });
        await publicPage.reload();
        await expect(publicPage.getByRole('heading', { level: 1, name: marker, exact: true })).toBeVisible();
      }
      await page.getByRole('checkbox', { name: 'Отображать документ на сайте (активен)', exact: true }).uncheck();
      await save(original.slug);
      expect((await page.request.get(`/api/legal-documents/${original.slug}`)).status()).toBe(404);
      await publicPage.goto(`/${original.slug}`);
      await expect(publicPage.getByRole('heading', { level: 1, name: marker, exact: true })).toHaveCount(0);
      await page.getByRole('checkbox', { name: 'Отображать документ на сайте (активен)', exact: true }).check();
      await save(original.slug);
      await publicPage.goto(`/${original.slug}`);
      await expect(publicPage.getByRole('heading', { level: 1, name: marker, exact: true })).toBeVisible();
    }
    expect(publicErrors).toEqual([]);
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    for (const { slug, title, description, content_html, is_active } of originals) {
      expect((await page.request.patch(`/api/admin/legal-documents/${slug}`, { headers, data: { title, description, content_html, is_active } })).status()).toBe(200);
    }
    await publicPage.close();
  }
});
