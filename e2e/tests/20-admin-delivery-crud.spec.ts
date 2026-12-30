import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const resource of ['zones', 'pickup-points']) {
  test(`${resource}: creating clears the form, edits persist and deletion removes the public record`, async ({ page, context }) => {
    await context.addInitScript(() => { if (window.top === window) localStorage.setItem('pobeda_cookie_consent', 'accepted'); });
    page.on('dialog', dialog => dialog.accept());
    const route = '/admin/delivery/' + resource;
    await page.goto('/admin/login?next=' + encodeURIComponent(route));
    await page.locator('[name=login]:visible').fill('+79990000001');
    await page.locator('[name=password]:visible').fill('StrongPassword123');
    await page.locator('[type=submit]:visible').click();
    await page.waitForURL('**' + route);
    const token = await page.evaluate(() => localStorage.getItem('admin_access_token') || sessionStorage.getItem('admin_access_token'));
    const headers = { Authorization: `Bearer ${token}` };
    const suffix = Date.now().toString();
    const name = `Delivery regression ${resource} ${suffix}`;
    const expand = page.getByRole('button', { name: resource === 'zones' ? 'Создание зоны' : 'Добавить точку' });
    if (resource === 'pickup-points' || await expand.isVisible()) {
      await expand.click();
      await expect(page.locator('button[aria-controls=pickup-create-form], button[aria-controls=delivery-create-form]:visible')).toHaveAttribute('aria-expanded', 'true');
    }
    const form = page.locator('main form').filter({ has: page.locator('[name=name]') }).first();
    await form.locator('[name=name]').fill(name);
    await form.locator('[name=city]').fill('Кизляр');
    if (resource === 'zones') {
      await form.locator('[name=delivery_price]').fill('15,25');
      await expect(form.locator('[name=delivery_price]')).toHaveValue('15.25');
      await form.locator('[name=min_order_amount]').fill('0');
    } else {
      await form.locator('[name=address]').fill('Контрольная улица, 7');
      await form.locator('[name=external_1c_id]').fill('delivery-regression-' + suffix);
    }
    let id: number | undefined;
    try {
      const created = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api' + route);
      await form.getByRole('button', { name: 'Создать', exact: true }).click();
      const response = await created;
      expect(response.status()).toBe(201);
      id = (await response.json()).id;
      if (resource === 'zones') await expect(form.locator('[name=name]')).toHaveValue('');
      else await expect(page.locator('#pickup-create-form')).toHaveCount(0);
      await expect(page.locator('main').getByText(resource === 'zones' ? 'Зона доставки создана.' : 'Точка самовывоза создана.', { exact: true })).toBeVisible();
      await expect(page.locator('main').getByText(/Cannot read|не удалось создать/i)).toHaveCount(0);
      const list = page.locator('section').filter({ has: page.getByRole('heading', { name: resource === 'zones' ? 'Список зон' : 'Список точек', exact: true }) });
      const listing = await (await page.request.get('/api' + route + '?limit=10&page=1', { headers })).json();
      await expect(list).toContainText(`${listing.items.length} из ${listing.total}`);
      const row = page.getByRole('row').filter({ hasText: name });
      await expect(row).toBeVisible();
      if (resource === 'zones') {
        const added = listing.items.find((item: { id: number }) => item.id === id);
        expect(added.tariff_zone_id).toEqual(expect.any(Number));
        expect(added.tariff_zone_name).toEqual(expect.any(String));
        await expect(row).toContainText(added.tariff_zone_id === id ? 'Действующий тариф' : `Сейчас действует «${added.tariff_zone_name}»`);
        await expect(row).toContainText('15,25');
      }
      await row.getByRole('button', { name: 'Редактировать', exact: true }).click();
      const edit = page.locator('main form').filter({ has: page.locator('[name=name]') }).last();
      const field = resource === 'zones' ? 'delivery_price' : 'address';
      const value = resource === 'zones' ? '20.50' : 'Контрольная улица, 8';
      await edit.locator(`[name=${field}]`).fill(value);
      const changed = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === `/api${route}/${id}`);
      await edit.getByRole('button', { name: /Сохранить/ }).click();
      expect((await changed).status()).toBe(200);
      await page.reload();
      await expect(row).toBeVisible();
      const persisted = await (await page.request.get('/api' + route + '?q=' + suffix, { headers })).json();
      const actual = persisted.items.find((item: { id: number }) => item.id === id);
      expect(actual).toBeDefined();
      if (resource === 'zones') expect(Number(actual[field])).toBe(20.5);
      else expect(actual[field]).toBe(value);
      const removed = page.waitForResponse(response => response.request().method() === 'DELETE' && new URL(response.url()).pathname === `/api${route}/${id}`);
      await row.getByRole('button', { name: 'Удалить', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
      expect((await removed).status()).toBe(200);
      await expect(row).toHaveCount(0);
      const listedResponse = await page.request.get('/api' + route + '?q=' + suffix, { headers });
      expect(listedResponse.status()).toBe(200);
      const listed = await listedResponse.json();
      expect(listed.items.some((item: { id: number }) => item.id === id)).toBe(false);
      if (resource === 'pickup-points') {
        expect((await page.request.get('/api/delivery/pickup-points/' + id)).status()).toBe(404);
      }
      id = undefined;
    } finally {
      if (id !== undefined) await page.request.delete(`/api${route}/${id}`, { headers });
    }
  });

  test(`${resource}: creating outside the selected city preserves the filtered rows and counts`, async ({ page, context }) => {
    await context.addInitScript(() => { if (window.top === window) localStorage.setItem('pobeda_cookie_consent', 'accepted'); });
    const suffix = Date.now().toString();
    const route = '/admin/delivery/' + resource;
    await page.goto('/admin/login?next=' + encodeURIComponent(route));
    await page.locator('[name=login]:visible').fill('+79990000001');
    await page.locator('[name=password]:visible').fill('StrongPassword123');
    await page.locator('[type=submit]:visible').click();
    await page.waitForURL(url => url.pathname === route);
    const token = await page.evaluate(() => localStorage.getItem('admin_access_token') || sessionStorage.getItem('admin_access_token'));
    const headers = { Authorization: `Bearer ${token}` };
    const available = await (await page.request.get('/api' + route, { headers })).json();
    const selectedCity = available.cities[0];
    expect(selectedCity).toBeTruthy();
    const selected = await (await page.request.get('/api' + route + '?limit=10&city=' + encodeURIComponent(selectedCity), { headers })).json();
    await page.goto(route + '?city=' + encodeURIComponent(selectedCity));
    const expand = page.getByRole('button', { name: resource === 'zones' ? 'Создание зоны' : 'Добавить точку' });
    if (resource === 'pickup-points' || await expand.isVisible()) {
      await expand.click();
      await expect(page.locator('button[aria-controls=pickup-create-form], button[aria-controls=delivery-create-form]:visible')).toHaveAttribute('aria-expanded', 'true');
    }
    const form = page.locator('main form').filter({ has: page.locator('[name=name]') }).first();
    const name = 'Outside filter ' + suffix;
    await form.locator('[name=name]').fill(name);
    await form.locator('[name=city]').fill('Тестовый город ' + suffix);
    if (resource === 'zones') {
      await form.locator('[name=delivery_price]').fill('10');
      await form.locator('[name=min_order_amount]').fill('0');
    } else {
      await form.locator('[name=address]').fill('Контрольная улица, 9');
      await form.locator('[name=external_1c_id]').fill('outside-filter-' + suffix);
    }
    let id: number | undefined;
    try {
      const created = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api' + route);
      await form.getByRole('button', { name: 'Создать', exact: true }).click();
      const response = await created;
      expect(response.status()).toBe(201);
      id = (await response.json()).id;
      if (resource === 'zones') await expect(form.locator('[name=name]')).toHaveValue('');
      else await expect(page.locator('#pickup-create-form')).toHaveCount(0);
      await expect(page.getByRole('row').filter({ hasText: name })).toHaveCount(0);
      const list = page.locator('section').filter({ has: page.getByRole('heading', { name: resource === 'zones' ? 'Список зон' : 'Список точек', exact: true }) });
      await expect(list).toContainText(`${selected.items.length} из ${selected.total}`);
      const saved = await (await page.request.get('/api' + route + '?q=' + suffix, { headers })).json();
      expect(saved.items.some((item: { id: number }) => item.id === id)).toBe(true);
      await page.reload();
      await expect(list).toContainText(`${selected.items.length} из ${selected.total}`);
      expect(new URL(page.url()).searchParams.get('city')).toBe(selectedCity);
    } finally {
      if (id !== undefined) expect((await page.request.delete(`/api${route}/${id}`, { headers })).status()).toBe(200);
    }
  });
}
