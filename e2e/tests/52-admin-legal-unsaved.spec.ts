import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

async function signIn(page: Page, baseURL?: string) {
  const context = page.context();
  const response = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(response.status()).toBe(200);
  const token: string = (await response.json()).access_token;
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
  return { Authorization: `Bearer ${token}` };
}

test('legal document switches and reloads protect unsaved drafts and discard only on confirmation', async ({ page, baseURL, browserName, consoleErrors }) => {
  test.setTimeout(90000);
  await signIn(page, baseURL);
  const writes: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/admin/legal-documents') && request.method() === 'PATCH') writes.push(request.url());
  });
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/admin/legal-documents');
    await page.waitForLoadState('networkidle');
    const description = page.getByRole('textbox', { name: 'Краткое описание документа', exact: true });
    const tabs = page.locator('main:visible nav:visible');
    await expect(description).toBeVisible();
    const initial = await description.inputValue();
    const selected = await tabs.locator('[aria-pressed=true]').innerText();
    const draft = `Unsaved legal draft ${width}`;
    await description.fill(draft);
    const dialog = page.getByRole('dialog', { name: 'Сохранить изменения?' });
    const other = tabs.locator('[aria-pressed=false]').first();
    const otherTitle = await other.innerText();
    await other.click();
    await dialog.getByRole('button', { name: 'Остаться' }).click();
    await expect(description).toHaveValue(draft);
    await expect(tabs.locator('[aria-pressed=true]')).toHaveText(selected);
    await tabs.locator('[aria-pressed=true]').click();
    await expect(dialog).toHaveCount(0);
    if (browserName === 'chromium') {
      const beforeUnload = page.waitForEvent('dialog', { timeout: 5000 });
      const reload = page.reload({ timeout: 3000 }).then(() => false, () => true);
      const warning = await beforeUnload;
      await warning.dismiss();
      expect(warning.type()).toBe('beforeunload');
      expect(await reload).toBe(true);
    } else {
      expect(await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(false);
    }
    await expect(description).toHaveValue(draft);
    const reset = page.getByRole('button', { name: 'Сбросить', exact: true });
    await reset.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Отмена' }).click();
    await expect(description).toHaveValue(draft);
    await reset.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Подтвердить' }).click();
    await expect(description).toHaveValue(initial);
    expect(await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true);
    await description.fill(draft);
    await other.click();
    await dialog.getByRole('button', { name: 'Уйти без сохранения' }).click();
    await expect(tabs.locator('[aria-pressed=true]')).toHaveText(otherTitle);
    await expect(description).toBeVisible();
    await expect(description).not.toHaveValue(draft);
    await expect(page.getByRole('button', { name: 'Сбросить', exact: true })).toHaveCount(0);
    await page.reload();
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  expect(writes).toEqual([]);
  expect(consoleErrors.errors).toEqual([]);
});

test('newer legal publication survives a stale editor and reload needs explicit consent', async ({ page, baseURL, consoleErrors }) => {
  const headers = await signIn(page, baseURL);
  const path = '/api/admin/legal-documents/offer';
  const original = await (await page.request.get(path, { headers })).json();
  await page.setViewportSize({ width: 320, height: 750 });
  await page.goto('/admin/legal-documents', { waitUntil: 'networkidle' });
  const tabs = page.locator('main:visible nav:visible');
  await tabs.getByRole('button', { name: /Публичная оферта/ }).click();
  const description = page.getByRole('textbox', { name: 'Краткое описание документа', exact: true });
  await expect(description).toHaveValue(original.description ?? '');
  const draft = 'Несохранённая правка с ноутбука';
  const newer = `Правка с телефона ${Date.now()}`;
  const save = page.getByRole('button', { name: 'Сохранить документ', exact: true }).first();
  const reload = page.getByRole('button', { name: 'Загрузить изменения', exact: true });
  try {
    await description.fill(draft);
    const response = await page.request.patch(path, { headers, data: { expected_updated_date: original.updated_date, description: newer } });
    expect(response.status()).toBe(200);
    await save.click();
    await expect(reload).toBeVisible();
    await reload.click();
    await page.getByRole('button', { name: 'Вернуться к правкам' }).click();
    await expect(description).toHaveValue(draft);
    expect((await (await page.request.get(path, { headers })).json()).description).toBe(newer);
    await reload.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Загрузить', exact: true }).click();
    await expect(description).toHaveValue(newer);
    await expect(save).toBeDisabled();
    await description.fill(draft);
    const saved = page.waitForResponse(res =>
      new URL(res.url()).pathname === path && res.request().method() === 'PATCH',
    );
    await save.click();
    expect((await saved).status()).toBe(200);
    await expect(save).toBeDisabled();
    await expect(reload).toHaveCount(0);
    expect((await (await page.request.get(path, { headers })).json()).description).toBe(draft);
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    const { description, content_html, is_active } = original;
    expect((await page.request.patch(path, { headers, data: { description, content_html, is_active } })).status()).toBe(200);
  }
});
