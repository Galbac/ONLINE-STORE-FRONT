import { openAdminSection } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page, context, baseURL }) => {
  const response = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(response.status()).toBe(200);
  const token = (await response.json()).access_token;
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
});

test('customer edits report errors and retries beside the form without losing keyboard focus', async ({ page, context, consoleErrors }) => {
  let reject = true;
  let pageRefreshRequests = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/admin/users/3' && request.headers()['rsc'] === '1') pageRefreshRequests++;
  });
  await context.route('**/api/admin/users/3', route => {
    if (route.request().method() !== 'PATCH') return route.continue();
    return route.fulfill(reject
      ? { status: 503, json: { detail: 'Контрольная ошибка сохранения покупателя' } }
      : { json: { user_id: 3, ...route.request().postDataJSON() } });
  });
  for (const width of [390, 768, 1440]) {
    reject = true;
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/admin/users/3');
    const card = await openAdminSection(page, 'Редактирование');
    await card.getByRole('textbox', { name: 'Имя', exact: true }).fill('Проверка формы ' + width);
    const submit = card.getByRole('button', { name: 'Сохранить', exact: true });
    await submit.focus();
    await page.keyboard.press('Enter');
    await expect(card.getByRole('alert')).toHaveText('Контрольная ошибка сохранения покупателя');
    await expect(card.getByRole('alert')).toBeInViewport({ ratio: 1 });
    await expect(submit).toBeFocused();
    reject = false;
    const saved = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === '/api/admin/users/3');
    await page.keyboard.press('Enter');
    const response = await saved;
    expect(response.status()).toBe(200);
    expect(response.request().postDataJSON()).toEqual({ name: 'Проверка формы ' + width });
    await expect(submit).toBeDisabled();
    await expect(page.getByText('Данные пользователя сохранены.', { exact: true })).toHaveCount(0);
    await expect(card.getByRole('alert')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  expect(consoleErrors.errors).toEqual([]);
  expect(pageRefreshRequests).toBe(0);
});

test('blocking accepts an omitted reason, serializes mutations and keeps block and unblock feedback visible', async ({ page, context, consoleErrors }) => {
  let release: (() => void) | undefined;
  let seen: (() => void) | undefined;
  let gate = Promise.resolve();
  let rejectBlock = true, rejectUnblock = true;
  let blockRequests = 0, updateRequests = 0;
  const blockBodies: unknown[] = [];
  await context.route('**/api/admin/users/3**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== 'PATCH') return route.continue();
    if (path.endsWith('/unblock')) return route.fulfill(rejectUnblock
      ? { status: 503, json: { detail: 'Контрольная ошибка разблокировки' } }
      : { json: { user_id: 3, is_blocked: false, message: 'Пользователь разблокирован' } });
    if (path.endsWith('/block')) {
      blockRequests++;
      blockBodies.push(request.postDataJSON());
      seen?.();
      await gate;
      return route.fulfill(rejectBlock
        ? { status: 503, json: { detail: 'Контрольная ошибка блокировки' } }
        : { json: { user_id: 3, is_blocked: true, message: 'Пользователь заблокирован' } });
    }
    updateRequests++;
    return route.fulfill({ json: { user_id: 3, ...request.postDataJSON() } });
  });
  for (const width of [390, 768, 1440]) {
    rejectBlock = rejectUnblock = true;
    blockRequests = updateRequests = 0;
    blockBodies.length = 0;
    gate = new Promise<void>(resolve => { release = resolve; });
    const requested = new Promise<void>(resolve => { seen = resolve; });
    try {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/admin/users/3');
      const edit = await openAdminSection(page, 'Редактирование');
      const card = await openAdminSection(page, 'Блокировка');
      const reason = card.getByRole('textbox', { name: 'Причина блокировки', exact: true });
      await reason.fill('x'.repeat(501));
      await expect(reason).toHaveValue('x'.repeat(500));
      await reason.fill('');
      const block = card.getByRole('button', { name: 'Заблокировать', exact: true });
      await block.focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: /Заблокировать покупателя/ });
      await expect(dialog).toContainText('на всех устройствах');
      await dialog.getByRole('button', { name: 'Назад' }).click();
      await expect(dialog).toHaveCount(0);
      expect(blockRequests).toBe(0);
      await expect(block).toBeFocused();
      await page.keyboard.press('Enter');
      await dialog.getByRole('button', { name: 'Заблокировать' }).click();
      await requested;
      await expect(block).toHaveAttribute('aria-disabled', 'true');
      await expect(edit.getByRole('button', { name: 'Сохранить', exact: true })).toHaveAttribute('aria-disabled', 'true');
      await card.locator('form').evaluate(form => { (form as HTMLFormElement).requestSubmit(); (form as HTMLFormElement).requestSubmit(); });
      await edit.locator('form').evaluate(form => (form as HTMLFormElement).requestSubmit());
      expect(blockRequests).toBe(1);
      expect(updateRequests).toBe(0);
      release?.();
      await expect(card.getByRole('alert')).toHaveText('Контрольная ошибка блокировки');
      await expect(card.getByRole('alert')).toBeInViewport({ ratio: 1 });
      await expect(block).toBeFocused();
      rejectBlock = false;
      await page.keyboard.press('Enter');
      await dialog.getByRole('button', { name: 'Заблокировать' }).click();
      await expect(card.getByRole('status')).toHaveText('Пользователь заблокирован');
      await expect(card.getByRole('status')).toBeInViewport({ ratio: 1 });
      expect(blockRequests).toBe(2);
      expect(blockBodies).toEqual([{}, {}]);
      const unblock = card.getByRole('button', { name: 'Разблокировать', exact: true });
      const enable = page.getByRole('dialog', { name: /Разблокировать покупателя/ }).getByRole('button', { name: 'Разблокировать' });
      await unblock.click();
      await enable.click();
      await expect(card.getByRole('alert')).toHaveText('Контрольная ошибка разблокировки');
      await expect(card.getByRole('alert')).toBeInViewport({ ratio: 1 });
      await expect(card.getByRole('status')).toHaveCount(0);
      rejectUnblock = false;
      await unblock.click();
      await enable.click();
      await expect(card.getByRole('status')).toHaveText('Пользователь разблокирован');
      await expect(card.getByRole('status')).toBeInViewport({ ratio: 1 });
      await expect(card.getByRole('button', { name: 'Заблокировать', exact: true })).toBeVisible();
      expect(updateRequests).toBe(0);
    } finally {
      release?.();
    }
  }
  expect(consoleErrors.errors).toEqual([]);
});
