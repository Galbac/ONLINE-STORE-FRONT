import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('staff creation protects early input until its handlers are ready', async ({ page, context, baseURL, consoleErrors }) => {
  const login = await page.request.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  const initial = await page.request.get('/admin/staff/create');
  expect(initial.status()).toBe(200);
  expect(/<fieldset\b[^>]*\bdisabled(?:=|\s|>)/.test(await initial.text())).toBe(true);
  await context.addInitScript(token => { sessionStorage.setItem('admin_access_token', token); localStorage.setItem('pobeda_cookie_consent', 'accepted'); }, token);
  let release!: () => void;
  const scripts = new Promise<void>(resolve => { release = resolve; });
  await context.route('**/_next/static/chunks/**', async route => { await scripts; await route.continue(); });
  try {
    await page.goto('/admin/staff/create', { waitUntil: 'commit' });
    const form = page.locator('form:visible').filter({ has: page.locator('[name=password]') });
    await expect(form.locator('[name=name]')).toBeDisabled();
    await expect(form.locator('[name=password]')).toBeDisabled();
    release();
    await expect(form.locator('[name=name]')).toBeEnabled();
    await form.locator('[name=name]').fill('Ввод после подготовки');
    await form.locator('[name=phone]').fill('+79990001006');
    await form.locator('[name=email]').fill('hydration-staff@example.com');
    await form.locator('[name=password]').fill('StrongPassword123');
    const password = form.locator('[name=password]');
    await expect(password).toHaveAttribute('type', 'password');
    await form.getByRole('button', { name: 'Показать пароль' }).click();
    await expect(password).toHaveAttribute('type', 'text');
    await form.locator('[name=name]').focus();
    await expect(password).toHaveAttribute('type', 'password');
    await expect(password).toHaveValue('StrongPassword123');
    await page.waitForLoadState('networkidle');
    await expect(form.locator('[name=name]')).toHaveValue('Ввод после подготовки');
    await expect(form.locator('[name=phone]')).toHaveValue('+7 (999) 000-10-06');
    await expect(form.locator('[name=email]')).toHaveValue('hydration-staff@example.com');
    const role = form.locator('select[name=role]');
    await expect(role).toHaveValue('');
    expect(await role.evaluate(field => (field as HTMLSelectElement).validity.valueMissing)).toBe(true);
    const submit = form.locator('button[type="submit"]');
    await expect(submit).toBeDisabled();
    await role.selectOption('manager');
    await expect(submit).toBeEnabled();
    await password.fill("123");
    await expect(submit).toBeDisabled();
    await password.fill("StrongPassword123");
    await expect(submit).toBeEnabled();
    expect(await form.evaluate(form => (form as HTMLFormElement).checkValidity())).toBe(true);
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    release();
    await context.unroute('**/_next/static/chunks/**');
  }
});
