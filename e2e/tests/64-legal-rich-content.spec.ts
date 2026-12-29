import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('published rich documents preserve lists, wrapped code, accessible tables and heading links', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(180_000);
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  const headers = { Authorization: `Bearer ${token}` };
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, token);
  type Snapshot = { slug: string; title: string; description: string | null; content_html: string; is_active: boolean };
  const originals: Snapshot[] = [];
  for (const slug of ['offer', 'privacy', 'personal-data-consent', 'cookies']) {
    const response = await page.request.get(`/api/admin/legal-documents/${slug}`, { headers });
    expect(response.status()).toBe(200);
    originals.push(await response.json());
  }
  const titles = ['1. Условия & гарантии', '2. Многострочный раздел'];
  const html = `<h2>1. Условия &amp; гарантии</h2><ul><li>Первый пункт</li><li>Второй пункт<ul><li>Вложенный пункт</li></ul></li></ul><ol><li>Номер один</li><li>Номер два</li></ol><h2>2. Многострочный\n<strong>раздел</strong></h2><pre><code>${'Z'.repeat(1000)}\nВторая строка &lt;safe&gt;</code></pre><table><thead><tr>${Array.from({ length: 8 }, (_, index) => `<th>Поле ${index + 1}</th>`).join('')}</tr></thead><tbody><tr>${Array.from({ length: 8 }, (_, index) => `<td>${index === 7 ? 'Я'.repeat(1000) : `Значение ${index + 1}`}</td>`).join('')}</tr></tbody></table>`;
  try {
    for (const original of originals) {
      const saved = await page.request.patch(`/api/admin/legal-documents/${original.slug}`, { headers, data: { content_html: html, is_active: true } });
      expect(saved.status()).toBe(200);
      expect((await saved.json()).content_html).toContain('<table>');
      for (const width of [390, 768, 1440]) {
        await page.goto(`/${original.slug}`);
        await page.setViewportSize({ width, height: 1000 });
        await page.waitForLoadState('networkidle');
        const article = page.locator('main article');
        await expect(article.locator('h2')).toHaveCount(2);
        const lists = await article.locator('ul,ol').evaluateAll(elements => elements.map(element => ({ tag: element.tagName, style: getComputedStyle(element).listStyleType })));
        expect(lists.length).toBe(3);
        expect(lists.every(list => list.style === (list.tag === 'OL' ? 'decimal' : 'disc'))).toBe(true);
        const toc = page.locator('aside nav[aria-label="Оглавление документа"]');
        expect(await toc.locator('a').allTextContents()).toEqual(titles);
        const pre = article.locator('pre');
        await expect(pre).toContainText('Z'.repeat(1000));
        expect(await pre.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
        const region = article.getByRole('region', { name: 'Таблица документа', exact: true });
        await expect(region).toHaveAttribute('tabindex', '0');
        await expect(region.getByRole('columnheader')).toHaveCount(8);
        await expect(region.getByRole('cell')).toHaveCount(8);
        expect(await region.evaluate(element => {
          const box = element.getBoundingClientRect();
          return box.left >= 0 && box.right <= innerWidth + 1;
        })).toBe(true);
        if (await region.evaluate(element => element.scrollWidth > element.clientWidth + 1)) {
          await region.focus();
          await page.keyboard.press('ArrowRight');
          await expect.poll(() => region.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
          await region.evaluate(element => { element.scrollLeft = 0; });
        }
        let links = toc.locator('a');
        if (width < 1024) {
          const trigger = page.getByRole('button', { name: /^Оглавление документа \(/ });
          await expect(trigger).toHaveAttribute('aria-expanded', 'false');
          await trigger.click();
          await expect(trigger).toHaveAttribute('aria-expanded', 'true');
          links = page.getByRole('navigation', { name: 'Мобильное оглавление' }).locator('a');
        }
        await links.nth(1).click();
        await expect(page).toHaveURL(new RegExp(`/${original.slug}#doc-sec-2$`));
        await page.goBack();
        await expect.poll(() => new URL(page.url()).hash).toBe('');
        await page.goForward();
        await expect.poll(() => new URL(page.url()).hash).toBe('#doc-sec-2');
        expect(await article.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
        const screenshot = await page.screenshot({ path: testInfo.outputPath(`${original.slug}-${width}-rich.png`), fullPage: true, scale: 'css', animations: 'disabled' });
        expect(screenshot.readUInt32BE(16)).toBeLessThanOrEqual(width + 1);
      }
      await page.emulateMedia({ media: 'print' });
      for (const width of [794, 1122, 1440]) {
        await page.setViewportSize({ width, height: 1123 });
        const article = page.locator('main article');
        const metrics = await article.evaluate(element => {
          const box = element.getBoundingClientRect();
          const container = element.closest('main')!.querySelector('.container')!.getBoundingClientRect();
          const region = element.querySelector('.legal-table-scroll')!;
          return {
            wideEnough: box.width >= container.width * 0.8,
            allColumnsFit: region.scrollWidth <= region.clientWidth + 1 && [...element.querySelectorAll('th,td')].every(cell => {
              const bounds = cell.getBoundingClientRect();
              return bounds.left >= box.left - 1 && bounds.right <= box.right + 1;
            }),
          };
        });
        expect(metrics).toEqual({ wideEnough: true, allColumnsFit: true });
        await expect(page.locator('main aside')).toBeHidden();
        const screenshot = await page.screenshot({ path: testInfo.outputPath(`${original.slug}-${width}-print.png`), fullPage: true, scale: 'css', animations: 'disabled' });
        expect(screenshot.readUInt32BE(16)).toBeLessThanOrEqual(width + 1);
      }
      await page.emulateMedia({ media: 'screen' });
      await page.goto('/admin/legal-documents');
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.waitForLoadState('networkidle');
      await page.locator('main:visible nav:visible button').filter({ has: page.getByText(original.title, { exact: true }) }).click();
      await expect(page.getByRole('link', { name: 'Открыть на сайте' })).toHaveAttribute('href', '/' + original.slug);
      await page.getByRole('button', { name: 'Предпросмотр', exact: true }).click();
      const preview = page.getByText('Предпросмотр документа на сайте', { exact: true }).locator('..').locator('..').locator('.rich-text-content');
      for (const width of [390, 768, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        const region = preview.getByRole('region', { name: 'Таблица документа', exact: true });
        await expect(region).toBeVisible();
        expect(await preview.locator('pre').evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
        expect(await region.evaluate(element => element.getBoundingClientRect().right <= innerWidth + 1)).toBe(true);
        if (await region.evaluate(element => element.scrollWidth > element.clientWidth + 1)) {
          await region.focus();
          await page.keyboard.press('ArrowRight');
          await expect.poll(() => region.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
          await page.keyboard.press('ArrowLeft');
          await expect.poll(() => region.evaluate(element => element.scrollLeft)).toBe(0);
        }
        const screenshot = await page.screenshot({ path: testInfo.outputPath(`${original.slug}-${width}-admin-preview.png`), fullPage: true, scale: 'css', animations: 'disabled' });
        expect(screenshot.readUInt32BE(16)).toBeLessThanOrEqual(width + 1);
      }
      await page.getByRole('button', { name: 'Редактор', exact: true }).click();
      const visualEditor = page.getByRole('textbox', { name: 'Текст документа', exact: true });
      await expect(visualEditor.locator('table')).toHaveCount(1);
      for (const width of [390, 768, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        expect(await visualEditor.evaluate(element => element.getBoundingClientRect().right <= innerWidth + 1)).toBe(true);
        const screenshot = await page.screenshot({ path: testInfo.outputPath(`${original.slug}-${width}-admin-editor.png`), fullPage: true, scale: 'css', animations: 'disabled' });
        expect(screenshot.readUInt32BE(16)).toBeLessThanOrEqual(width + 1);
      }
      await page.getByRole('button', { name: 'HTML', exact: true }).click();
      const rawHtml = await page.getByRole('textbox', { name: 'HTML-код документа' }).inputValue();
      expect(rawHtml).toContain('<table>');
      expect(rawHtml).not.toContain('legal-table-scroll');
    }
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    for (const { slug, description, content_html, is_active } of originals) {
      expect((await page.request.patch(`/api/admin/legal-documents/${slug}`, { headers, data: { description, content_html, is_active } })).status()).toBe(200);
    }
  }
});
