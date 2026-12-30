import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const resource of ['products', 'promo-codes', 'staff']) {
  test(`${resource}: create opens the saved card, updates survive reload and deletion updates the list`, async ({ page, context }) => {
    await context.addInitScript(() => { if (window.top === window) localStorage.setItem('pobeda_cookie_consent', 'accepted'); });
    page.on('dialog', dialog => dialog.accept());
    const route = `/admin/${resource}`;
    await page.goto(`/admin/login?next=${encodeURIComponent(route + '/create')}`);
    await page.locator('[name=login]:visible').fill('+79990000001');
    await page.locator('[name=password]:visible').fill('StrongPassword123');
    await page.locator('[type=submit]:visible').click();
    await page.waitForURL(url => url.pathname === route + '/create');
    const token = await page.evaluate(() => localStorage.getItem('admin_access_token') || sessionStorage.getItem('admin_access_token'));
    const headers = { Authorization: `Bearer ${token}` };
    const suffix = Date.now().toString();
    const name = `Write regression ${resource} ${suffix}`;
    const form = page.locator('main form').filter({ has: page.locator('input[name=name]') }).first();
    await form.locator('[name=name]').fill(name);
    if (resource === 'products') {
      await form.locator('[name=slug]').fill(`write-regression-${suffix}`);
      const prices = page.locator('summary:visible').filter({ hasText: 'Цена и остатки' });
      if (await prices.isVisible()) await prices.click();
      await form.locator('[name=price]').fill('125.25');
      await expect(form.locator('[name=stock_quantity]')).toHaveCount(0);
      const category = form.locator('[name=category_id]');
      expect(await category.evaluate(element => (element as HTMLSelectElement).validity.valueMissing)).toBe(true);
      const categoryId = await category.locator('option').nth(1).getAttribute('value');
      await category.selectOption(categoryId!);
    } else if (resource === 'promo-codes') {
      await form.locator('[name=code]').fill(`WRITE${suffix}`);
      await form.locator('[name=discount_value]').fill('12');
    } else {
      await form.locator('[name=phone]').fill(`+7992${suffix.slice(-7)}`);
      await form.locator('[name=password]').fill('StrongPassword123');
      await form.locator('[name=role]').selectOption('manager');
    }
    let id: number | undefined;
    let deleted = false;
    try {
      const created = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api${route}`);
      await form.locator('button[type=submit]').first().click();
      const response = await created;
      expect(response.status()).toBe(201);
      await expect(page).toHaveURL(new RegExp(`${route}/\\d+$`));
      id = Number(new URL(page.url()).pathname.split('/').pop());
      const basic = page.locator('details:not([open]) > summary:visible').filter({ hasText: resource === 'products' ? 'Основное' : 'Редактирование' });
      if (resource === 'staff' && page.viewportSize()!.width < 1024) await basic.click();
      if (resource === 'products' && await basic.isVisible()) await basic.click();
      await expect(form.locator('[name=name]')).toHaveValue(name);
      if (resource === 'products') {
        const store = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Цены и остатки по магазинам' }) }).locator('form').first();
        const stock = store.locator('[name=stock_quantity]').first();
        await expect(stock).toHaveValue('0');
        await stock.fill('17');
        const saved = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname.startsWith(`/api/admin/products/${id}/stores/`));
        await store.getByRole('button', { name: 'Сохранить цены и остатки' }).click();
        expect((await saved).status()).toBe(200);
        await page.reload();
        await expect(stock).toHaveValue('17');
        if (await basic.isVisible()) await basic.click();
      }
      const updatedName = name + ' updated';
      await form.locator('[name=name]').fill(updatedName);
      const changed = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === `/api${route}/${id}`);
      const navigated = resource === 'promo-codes' ? page.waitForEvent('domcontentloaded') : null;
      await form.locator('button[type=submit]').first().click();
      expect((await changed).status()).toBe(200);
      if (navigated) await navigated;
      await page.reload();
      await expect(form.locator('[name=name]')).toHaveValue(updatedName);
      const persisted = await (await page.request.get(`/api${route}/${id}`, { headers })).json();
      expect(persisted.name).toBe(updatedName);
      if (resource === 'products') {
        expect(Number(persisted.price)).toBe(125.25);
        expect(Number(persisted.stock_quantity)).toBe(17);
        expect(persisted.seo.meta_title).toContain(updatedName + ' — купить с доставкой');
      }
      const danger = page.locator('details:not([open]) > summary:visible').filter({ hasText: /Опасная зона|Удаление/ });
      if (await danger.isVisible()) await danger.click();
      const removed = page.waitForResponse(response => response.request().method() === 'DELETE' && new URL(response.url()).pathname === `/api${route}/${id}`);
      await page.locator('main').getByRole('button', { name: 'Удалить', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
      expect((await removed).status()).toBe(200);
      deleted = true;
      await expect(page).toHaveURL(new RegExp(`${route}$`));
      const listed = await (await page.request.get(`/api${route}?q=${suffix}`, { headers })).json();
      expect(listed.items.some((item: { id: number }) => item.id === id)).toBe(false);
    } finally {
      if (id !== undefined && !deleted) await page.request.delete(`/api${route}/${id}`, { headers });
    }
  });
}

test('banner edits persist, inactive banners leave the public feed, and 204 deletion removes the UI card', async ({ customer, context }) => {
  test.setTimeout(90_000);
  const { page } = customer;
  await page.goto('/admin/login?next=%2Fadmin%2Fbanners');
  await page.locator('[name=login]:visible').fill('+79990000001');
  await page.locator('[name=password]:visible').fill('StrongPassword123');
  await page.locator('[type=submit]:visible').click();
  await page.waitForURL('**/admin/banners');
  const token = await page.evaluate(() => localStorage.getItem('admin_access_token') || sessionStorage.getItem('admin_access_token'));
  const headers = { Authorization: `Bearer ${token}` };
  const title = `Banner regression ${Date.now()}`;
  let id: number | undefined;
  try {
    await page.getByRole('button', { name: /^Добавить( баннер)?$/ }).click();
    await page.getByPlaceholder('Свежие яблоки со скидкой 20%').fill(title);
    const created = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/admin/banners');
    await page.getByRole('button', { name: 'Создать баннер', exact: true }).click();
    expect((await created).status()).toBe(201);
    id = (await (await created).json()).id;
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const latest = async () => {
      const result = await page.request.get(`/api/admin/banners?banner_id=${id}`, { headers });
      expect(result.ok()).toBe(true);
      return (await result.json()).items[0];
    };
    const initial = await latest();
    expect(initial.clicks.total).toBe(0);
    const shopper = await context.newPage();
    for (let count = 1; count <= 2; count++) {
      await shopper.goto('/');
      const tile = shopper.getByRole('link').filter({ hasText: title });
      await expect(tile).toBeVisible();
      const clicked = shopper.waitForResponse(r => new URL(r.url()).pathname === `/api/banners/${id}/clicks`);
      await tile.click();
      expect((await clicked).status()).toBe(204);
      await shopper.waitForURL('**/catalog');
      expect((await latest()).clicks).toMatchObject({ total: count, unique: 1, web: count, web_unique: 1 });
    }
    await shopper.close();

    const stats = page.locator('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) }).locator('details');
    const reloadClicks = () => page.waitForResponse(r => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/admin/banners');
    const expanded = reloadClicks();
    await stats.locator('summary').click();
    expect((await expanded).ok()).toBeTruthy();
    await expect(stats.getByRole('row', { name: 'Сайт 2 1' })).toBeVisible();
    const refreshed = reloadClicks();
    await page.getByRole('button', { name: 'Обновить статистику баннеров' }).click();
    expect((await refreshed).ok()).toBeTruthy();
    await expect(stats.getByRole('row', { name: 'Сайт 2 1' })).toBeVisible();

    await page.getByRole('button', { name: `Редактировать ${title}`, exact: true }).click();
    const editor = page.locator('#banner-editor');
    await expect(editor.getByRole('region', { name: 'Предпросмотр баннера на сайте' })).toContainText(title);
    const pushTitle = editor.locator('[name=push_title]');
    const pushBody = editor.locator('[name=push_body]');
    if (!await pushTitle.isVisible()) await editor.locator('summary').filter({ hasText: 'Пуш при публикации' }).click();
    await pushTitle.fill('Подарки к празднику');
    await pushBody.fill('Сочные мандарины уже на полках');
    await page.getByRole('button', { name: 'Сохранить баннер', exact: true }).click();
    const publish = page.getByRole('dialog', { name: /^Сохранить баннер с рассылкой/ });
    await expect(publish).toContainText('Сочные мандарины уже на полках');
    await publish.getByRole('button', { name: 'К правкам' }).click();
    await expect(publish).toHaveCount(0);
    await expect(pushTitle).toBeEditable();
    await expect(pushTitle).toHaveValue('Подарки к празднику');
    const afterCancel = await latest();
    expect(afterCancel.updated_date).toBe(initial.updated_date);
    expect(afterCancel.push_title).toBeFalsy();
    await pushTitle.clear();
    await pushBody.clear();

    await page.getByPlaceholder('К товарам', { exact: true }).first().fill('Выбрать товары');
    const other = await page.request.patch(`/api/admin/banners/${id}`, { headers, data: { button_text: 'Посмотреть', expected_updated_date: initial.updated_date } });
    expect(other.ok()).toBe(true);
    const conflict = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/admin/banners/${id}`);
    await page.getByRole('button', { name: 'Сохранить баннер', exact: true }).click();
    expect((await conflict).status()).toBe(409);
    const reload = page.getByRole('button', { name: 'Загрузить новую версию' });
    await reload.click();
    await page.getByRole('dialog').getByRole('button', { name: 'К правкам' }).click();
    await expect(editor.getByPlaceholder('К товарам', { exact: true }).first()).toHaveValue('Выбрать товары');
    await reload.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Загрузить' }).click();
    await expect(editor.getByPlaceholder('К товарам', { exact: true }).first()).toHaveValue('Посмотреть');
    const schedule = page.locator('details:not([open]) > summary:visible').filter({ hasText: 'Места и время показа' });
    if (await schedule.isVisible()) await schedule.click();
    await page.getByRole('checkbox', { name: 'Активен', exact: true }).uncheck();
    const updated = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === `/api/admin/banners/${id}`);
    await page.getByRole('button', { name: 'Сохранить баннер', exact: true }).click();
    expect((await updated).status()).toBe(200);
    await page.reload();
    const publicFeed = await (await page.request.get('/api/banners')).json();
    expect(publicFeed.items.some((item: { id: number }) => item.id === id)).toBe(false);
    const removed = page.waitForResponse(response => response.request().method() === 'DELETE' && new URL(response.url()).pathname === `/api/admin/banners/${id}`);
    await page.getByRole('button', { name: `Удалить ${title}`, exact: true }).click();
    await page.getByRole('dialog', { name: 'Удалить баннер?' }).getByRole('button', { name: 'Удалить' }).click();
    expect((await removed).status()).toBe(204);
    await expect(page.getByRole('heading', { name: title, exact: true })).toHaveCount(0);
    id = undefined;
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
  } finally {
    if (id !== undefined) await page.request.delete(`/api/admin/banners/${id}`, { headers });
  }
});
