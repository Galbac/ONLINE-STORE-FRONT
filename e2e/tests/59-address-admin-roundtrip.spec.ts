import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('address UI preserves the building and updates warmed admin details after each mutation', async ({ page, context, baseURL }) => {
  test.setTimeout(180_000);
  const login = async (phone: string) => {
    const response = await page.request.post('/api/auth/login', { data: { login: phone, password: 'StrongPassword123' } });
    expect(response.status()).toBe(200);
    return (await response.json()).access_token as string;
  };
  const customer = await login('+79990000003');
  const admin = await login('+79990000001');
  const headers = { Authorization: `Bearer ${customer}` };
  const adminHeaders = { Authorization: `Bearer ${admin}` };
  await context.addCookies([
    { name: 'access_token', value: customer, url: new URL(baseURL!).origin },
    { name: 'admin_access_token', value: admin, url: new URL(baseURL!).origin },
  ]);
  await context.addInitScript(({ customer, admin }) => {
    localStorage.setItem('access_token', customer);
    sessionStorage.setItem('admin_access_token', admin);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, { customer, admin });
  const original = (await (await page.request.get('/api/profile/addresses', { headers })).json()).items;
  const originalDefault = original.find((address: { is_default: boolean }) => address.is_default)?.id;
  const owned: number[] = [];
  const adminPage = await context.newPage();
  const warm = async () => expect((await page.request.get('/api/admin/users/3', { headers: adminHeaders })).status()).toBe(200);
  const verify = async () => {
    const client = (await (await page.request.get('/api/profile/addresses', { headers })).json()).items;
    const detail = await page.request.get('/api/admin/users/3', { headers: adminHeaders });
    expect(detail.status()).toBe(200);
    const addresses = (await detail.json()).addresses;
    expect(addresses.map((a: { id: number }) => a.id).sort()).toEqual(client.map((a: { id: number }) => a.id).sort());
    for (const address of client) {
      expect(addresses.find((a: { id: number }) => a.id === address.id)).toMatchObject({
        street: address.street, house: address.house, building: address.building,
        intercom: address.intercom, is_default: address.is_default,
      });
    }
    await adminPage.goto('/admin/users/3');
    const section = adminPage.locator('details').filter({
      has: adminPage.locator('summary').filter({ hasText: /^Адреса$/ }),
    }).filter({ visible: true });
    if ((adminPage.viewportSize()?.width ?? 1440) < 1024 && await section.getAttribute('open') === null) {
      await section.locator('summary').click();
    }
    await expect(section).toHaveAttribute('open', '');
    await expect(section.locator('article')).toHaveCount(client.length);
    for (const id of owned) {
      const address = client.find((a: { id: number }) => a.id === id);
      if (!address) continue;
      const card = section.locator('article').filter({ hasText: address.street });
      if (address.building) await expect(card).toContainText(`к. ${address.building}`);
      await expect(card).toContainText(`домофон ${address.intercom}`);
      await expect(card.getByText('По умолчанию', { exact: true })).toHaveCount(address.is_default ? 1 : 0);
    }
    const count = adminPage.locator('article').filter({ has: adminPage.getByText('Адресов', { exact: true }) }).filter({ visible: true });
    await expect(count).toContainText(String(client.length));
  };
  try {
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await adminPage.setViewportSize({ width, height: 1000 });
      const street = `Проверка корпуса ${width} ${Date.now()}`;
      await page.goto('/profile');
      await page.getByRole('button', { name: 'Добавить адрес', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: /Новый адрес доставки|Редактировать адрес/ });
      await dialog.getByLabel('Название адреса').fill('Работа');
      await dialog.getByRole('button', { name: 'Добавить адрес', exact: true }).click();
      await expect(dialog.getByText('Укажите улицу', { exact: true })).toBeVisible();
      await expect(dialog.getByText('Укажите номер дома', { exact: true })).toBeVisible();
      await dialog.getByLabel('Город').fill('Кизляр');
      await dialog.getByLabel('Улица').fill(street);
      await dialog.getByLabel(/^Дом\s*\*/).fill('17');
      await expect(dialog.getByLabel('Корпус', { exact: true })).toBeVisible();
      await dialog.getByLabel('Корпус', { exact: true }).fill('Б');
      await dialog.getByLabel('Домофон', { exact: true }).fill('51');
      const photo = dialog.getByRole('img', { name: 'Фото подъезда' });
      await dialog.locator('input[type="file"]').setInputFiles({
        name: 'entrance.png', mimeType: 'image/png',
        buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
      });
      await expect(photo).toBeVisible();
      await warm();
      const created = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/profile/addresses');
      await dialog.getByRole('button', { name: 'Добавить адрес', exact: true }).click();
      const response = await created;
      expect(response.status()).toBe(201);
      const saved = await response.json();
      expect(saved.has_photo).toBe(true);
      expect(saved).not.toHaveProperty('entrance_photo');
      const id = saved.id as number;
      owned.push(id);
      await expect(dialog).toHaveCount(0);
      const manage = page.getByRole('button', { name: 'Управлять', exact: true });
      await manage.click();
      const book = page.getByRole('dialog', { name: 'Мои адреса' });
      const card = book.locator('article').filter({ hasText: street });
      await expect(card).toContainText('Работа');
      await expect(card).toContainText('к. Б');
      await verify();
      await page.reload();
      await manage.click();
      await expect(card).toContainText('к. Б');
      await card.getByRole('button', { name: 'Редактировать', exact: true }).click();
      await expect(dialog.getByLabel('Корпус', { exact: true })).toHaveValue('Б');
      await expect(photo).toHaveCount(0);
      const read = page.waitForResponse(r => new URL(r.url()).pathname === `/api/profile/addresses/${id}/entrance-photo`);
      await dialog.getByRole('button', { name: 'Показать фото' }).click();
      expect((await read).status()).toBe(200);
      await expect(photo).toBeVisible();
      await dialog.getByRole('button', { name: 'Удалить фото' }).click();
      await expect(photo).toHaveCount(0);
      await dialog.getByRole('button', { name: 'Вернуть фото' }).click();
      await expect(photo).toBeVisible();
      await dialog.getByLabel('Корпус', { exact: true }).fill('В');
      await expect(dialog.getByText(/Прежнее фото подъезда/)).toBeVisible();
      await expect(photo).toHaveCount(0);
      await warm();
      const updated = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/profile/addresses/${id}`);
      await dialog.getByRole('button', { name: 'Сохранить изменения', exact: true }).click();
      const moved = await updated;
      expect(moved.status()).toBe(200);
      expect((await moved.json()).has_photo).toBe(false);
      await expect(dialog).toHaveCount(0);
      await expect(card).toContainText('к. В');
      await verify();
      await card.getByRole('button', { name: 'Редактировать', exact: true }).click();
      await expect(dialog.getByLabel('Корпус', { exact: true })).toHaveValue('В');
      await dialog.getByLabel('Корпус', { exact: true }).fill('');
      const primary = dialog.getByRole('checkbox');
      if (!await primary.isChecked()) await primary.check();
      await warm();
      const cleared = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/profile/addresses/${id}`);
      await dialog.getByRole('button', { name: 'Сохранить изменения', exact: true }).click();
      const clearedResponse = await cleared;
      expect(clearedResponse.status()).toBe(200);
      expect((await clearedResponse.json()).building).toBeNull();
      await expect(dialog).toHaveCount(0);
      await expect(card).not.toContainText('к. В');
      await expect(card.getByText('Основной адрес', { exact: true })).toBeVisible();
      await verify();
      await warm();
      const removed = page.waitForResponse(r => r.request().method() === 'DELETE' && new URL(r.url()).pathname === `/api/profile/addresses/${id}`);
      await card.getByRole('button', { name: 'Удалить', exact: true }).click();
      await page.getByRole('dialog', { name: 'Удалить сохранённый адрес доставки?' })
        .getByRole('button', { name: 'Удалить', exact: true }).click();
      expect((await removed).status()).toBe(200);
      await expect(card).toHaveCount(0);
      await book.getByRole('button', { name: 'Закрыть' }).click();
      await verify();
    }
  } finally {
    for (const id of owned) await page.request.delete(`/api/profile/addresses/${id}`, { headers });
    if (originalDefault) expect((await page.request.patch(`/api/profile/addresses/${originalDefault}`, { headers, data: { is_default: true } })).status()).toBe(200);
    await adminPage.close();
  }
});
