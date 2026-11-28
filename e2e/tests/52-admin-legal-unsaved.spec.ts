import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('legal document switches and reloads protect unsaved drafts and discard only on confirmation', async ({ page, context, baseURL, consoleErrors }) => {
  test.setTimeout(90000);
  const response = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(response.status()).toBe(200);
  const token: string = (await response.json()).access_token;
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
  const writes: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/admin/legal-documents') && request.method() === 'PATCH') writes.push(request.url());
  });
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/admin/legal-documents');
    await page.waitForLoadState('networkidle');
    const title = page.getByRole('textbox', { name: 'Название документа', exact: true });
    const tabs = page.locator('main nav');
    await expect(title).toBeVisible();
    const initial = await title.inputValue();
    const selected = await tabs.locator('[aria-pressed=true]').innerText();
    const draft = `Unsaved legal draft ${width}`;
    await title.fill(draft);
    const dialogs: string[] = [];
    const dismiss = async (dialog: import('@playwright/test').Dialog) => { dialogs.push(dialog.type()); await dialog.dismiss(); };
    page.on('dialog', dismiss);
    await tabs.locator('[aria-pressed=false]').first().click();
    await expect(title).toHaveValue(draft);
    expect(await tabs.locator('[aria-pressed=true]').innerText()).toBe(selected);
    expect(dialogs).toEqual(['confirm']);
    await tabs.locator('[aria-pressed=true]').click();
    expect(dialogs).toEqual(['confirm']);
    const beforeUnload = page.waitForEvent('dialog', { timeout: 5000 });
    await page.getByRole('textbox', { name: 'Название документа', exact: true }).click();
    const reload = page.reload({ timeout: 2000 }).then(() => false, () => true);
    expect((await beforeUnload).type()).toBe('beforeunload');
    expect(await reload).toBe(true);
    await expect(title).toHaveValue(draft);
    page.off('dialog', dismiss);
    await page.getByRole('button', { name: 'Сбросить', exact: true }).click();
    await expect(title).toHaveValue(initial);
    await title.fill(draft);
    page.once('dialog', dialog => dialog.accept());
    const other = tabs.locator('[aria-pressed=false]').first();
    const otherTitle = await other.innerText();
    await other.click();
    await expect(title).toHaveValue(otherTitle);
    await expect(page.getByRole('button', { name: 'Сбросить', exact: true })).toHaveCount(0);
    await page.reload();
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  expect(writes).toEqual([]);
  expect(consoleErrors.errors).toEqual([]);
});
