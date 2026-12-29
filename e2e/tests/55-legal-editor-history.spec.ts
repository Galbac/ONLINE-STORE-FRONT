import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('editor undo and redo cannot restore fragments replaced in HTML mode or by reset', async ({ page, context, baseURL, consoleErrors }) => {
  test.setTimeout(90000);
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token: string = (await login.json()).access_token;
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
  const writes: string[] = [];
  page.on('request', request => { if (request.method() === 'PATCH' && new URL(request.url()).pathname.startsWith('/api/admin/legal-documents')) writes.push(request.url()); });
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/admin/legal-documents');
    await page.waitForLoadState('networkidle');
    const editor = page.locator('[contenteditable=true]');
    const original = await editor.innerHTML();
    const seed = async (text: string) => {
      await page.getByRole('button', { name: 'HTML', exact: true }).click();
      await page.getByPlaceholder('HTML-код документа...').fill(`<p>${text}</p>`);
      await page.getByRole('button', { name: 'Редактор', exact: true }).click();
      await expect(editor).toHaveText(text);
      await editor.evaluate(element => {
        element.focus();
        const range = document.createRange();
        range.selectNodeContents(element);
        const selection = getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
      });
    };
    for (const tag of ['h2', 'h3', 'h4', 'blockquote']) {
      await seed(`Stale fragment ${tag}`);
      await page.getByRole('combobox', { name: 'Формат блока текста', exact: true }).selectOption(tag);
      await expect(editor.locator(tag)).toHaveText(`Stale fragment ${tag}`);
    }
    await seed('Current source');
    await editor.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.insertText(`Current undo ${width}`);
    await page.keyboard.press('ControlOrMeta+A');
    await page.getByTitle('Жирный (Ctrl+B)', { exact: true }).click();
    await expect(editor.locator('b,strong')).toHaveCount(1);
    const beforeUndo = await editor.innerHTML();
    await page.getByTitle('Отменить (Ctrl+Z)', { exact: true }).click();
    expect(await editor.innerHTML()).not.toBe(beforeUndo);
    await page.getByTitle('Повторить (Ctrl+Y)', { exact: true }).click();
    await expect(editor).toHaveText(`Current undo ${width}`);
    expect(await editor.innerHTML()).toBe(beforeUndo);
    await page.getByRole('button', { name: 'Сбросить', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Подтвердить' }).click();
    await expect.poll(() => editor.innerHTML()).toBe(original);
    for (const title of ['Отменить (Ctrl+Z)', 'Повторить (Ctrl+Y)']) {
      await page.getByTitle(title, { exact: true }).click();
      expect(await editor.innerHTML()).toBe(original);
    }
    await expect(page.getByRole('textbox', { name: 'Текст документа', exact: true })).toHaveAttribute('aria-multiline', 'true');
    await expect(page.getByRole('button', { name: 'Сбросить', exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  expect(writes).toEqual([]);
  expect(consoleErrors.errors).toEqual([]);
});
