import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('manager sees permitted sections and cannot edit an administrator or select its role', async ({ page, context }) => {
  await context.addInitScript(() => { if (window.top === window) localStorage.setItem('pobeda_cookie_consent', 'accepted'); });
  const response = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  const headers = { Authorization: `Bearer ${(await response.json()).access_token}` };
  const suffix = Date.now().toString();
  const created = await page.request.post('/api/admin/staff', { headers, data: {
    name: `Protected admin ${suffix}`, phone: `+7991${suffix.slice(-7)}`, role: 'admin', password: 'StrongPassword123',
  } });
  expect(created.status()).toBe(201);
  const admin = await created.json();
  try {
    await page.goto(`/admin/login?next=${encodeURIComponent('/admin/staff/' + admin.id)}`);
    await page.locator('[name=login]:visible').fill('+79990000002');
    await page.locator('[name=password]:visible').fill('StrongPassword123');
    await page.locator('[type=submit]:visible').click();
    await page.waitForURL('**/admin/staff/' + admin.id);
    await expect(page.locator('main [name=name]')).toBeDisabled();
    const danger = page.locator('summary:visible').filter({ hasText: 'Опасная зона' });
    if (await danger.isVisible()) await danger.click();
    await expect(page.locator('main').getByRole('button', { name: 'Деактивировать', exact: true })).toBeDisabled();
    await expect(page.locator('main').getByRole('button', { name: 'Удалить', exact: true })).toHaveCount(0);
    await expect(page.locator('main [name=role]')).toHaveCount(0);
    await page.goto('/admin/staff/create');
    await expect(page.locator('main [name=role]')).toBeVisible();
    await expect(page.locator('main [name=role] option[value=admin]')).toHaveCount(0);
    await expect(page.locator('main [name=role] option[value=manager]')).toHaveCount(1);
    const menuButton = page.getByRole('button', { name: 'Открыть меню навигации', exact: true });
    if (await menuButton.isVisible()) await menuButton.click();
    const navigation = page.getByRole('navigation', { name: 'Разделы админки' });
    const support = navigation.getByRole('link', { name: /^Поддержка(?: Новых обращений [\d\s]+)?$/ });
    await expect(support).toBeVisible();
    await expect(support).toHaveAttribute('href', '/admin/feedback');
    await expect(navigation.getByRole('link', { name: 'Отзывы', exact: true })).toBeVisible();
    await expect(navigation.getByRole('link', { name: '1С Синхронизация', exact: true })).toBeVisible();
    await expect(navigation.getByRole('link', { name: 'Настройки', exact: true })).toHaveCount(0);
    await expect(navigation.getByRole('link', { name: 'Баннеры', exact: true })).toHaveCount(0);
    for (const resource of ['zones', 'pickup-points']) {
      await page.goto('/admin/delivery/' + resource);
      const create = page.getByRole('button', { name: resource === 'zones' ? 'Создание зоны' : 'Добавить точку' });
      if (resource === 'pickup-points' || await create.isVisible()) {
        await expect(create).toHaveAttribute('aria-expanded', 'false');
        await create.click();
        await expect(page.locator('button[aria-controls=pickup-create-form], button[aria-controls=delivery-create-form]:visible')).toHaveAttribute('aria-expanded', 'true');
      }
      await expect(page.locator('main').getByRole('button', { name: 'Создать', exact: true })).toBeEnabled();
      await expect(page.locator('main').getByRole('button', { name: 'Редактировать', exact: true }).first()).toBeDisabled();
      await expect(page.locator('main').getByRole('button', { name: 'Удалить', exact: true }).first()).toBeDisabled();
    }
    await page.goto('/admin/integration/1c');
    for (const kind of ['товары', 'цены', 'остатки', 'заказы']) {
      await expect(page.getByRole('button', { name: 'Синхронизировать ' + kind, exact: true })).toBeDisabled();
    }
    await expect(page.getByRole('button', { name: 'Обновить', exact: true })).toBeEnabled();
  } finally {
    expect((await page.request.delete(`/api/admin/staff/${admin.id}`, { headers })).status()).toBe(200);
  }
});
