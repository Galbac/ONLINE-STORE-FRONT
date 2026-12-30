import { findOrderFixture } from '../helpers/order-fixture';
import { expect, test } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('support keeps the order from the receipt, server topics and editable account details', async ({ customer, consoleErrors }) => {
  const { page, headers } = customer;
  const order = await findOrderFixture(page.request, headers, 'on_delivery', 'paid');
  const me = await (await page.request.get('/api/auth/me', { headers })).json();
  const settings = await (await page.request.get('/api/settings')).json();
  const topics: string[] = settings.mobile_home.support_topics;
  await page.setViewportSize({ width: 390, height: 852 });
  await page.goto('/profile/orders/' + order.id);
  const support = page.getByRole('link', { name: 'Связаться с поддержкой', exact: true });
  await expect(support).toHaveAttribute('href', '/feedback?order_id=' + order.id);
  await page.getByRole('button', { name: 'Чек 54-ФЗ' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Спросить о чеке' }).click();
  await expect(page.locator('#feedback-order-id')).toHaveValue(order.order_number);
  await expect(page.locator('#feedback-message')).toHaveValue(/чек/);
  await expect(page.locator('#feedback-name')).toHaveValue(me.name);
  const phone = page.locator('#feedback-phone');
  await expect.poll(async () => (await phone.inputValue()).replace(/\D/g, '')).toBe(me.phone.replace(/\D/g, ''));
  const select = page.getByRole('combobox', { name: 'Тема обращения' });
  await expect(select.locator('option')).toHaveText(['Выберите тему обращения', ...topics]);
  const subject = topics.find(topic => /чек/i.test(topic)) ?? topics.at(-1)!;
  await select.selectOption({ label: subject });
  await page.locator('#feedback-email').fill('');
  const message = 'Подскажите, как получить чек? ' + Date.now();
  await page.locator('#feedback-message').fill(message);
  await expect(page.locator('#feedback-agreement')).not.toBeChecked();
  await page.getByLabel('Прикрепить файлы к обращению').setInputFiles([
    'public/icon-192x192.png', 'public/brand-emblem.png', 'public/icon-192x192.png',
  ]);
  await page.getByRole('button', { name: 'Просмотреть фото 2', exact: true }).click();
  const album = page.getByRole('dialog', { name: /Просмотр фотографии/ });
  await expect(album).toContainText('2 из 3');
  await page.keyboard.press('ArrowRight');
  await expect(album).toContainText('3 из 3');
  await page.keyboard.press('Escape');
  await expect(album).toHaveCount(0);
  await page.getByRole('button', { name: /Удалить фото brand-emblem/ }).click();
  await expect(page.locator('#feedback-message')).toHaveValue(message);
  await page.locator('#feedback-agreement').check();
  await page.getByRole('button', { name: 'Отправить обращение' }).click();
  await expect(page.getByRole('heading', { name: 'Ваше обращение принято!' })).toBeVisible();
  const code = await page.getByText(/^#POB-\d+$/).first().innerText();
  const response = await page.request.get('/api/profile/feedback/' + Number(code.slice(5)), { headers });
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({
    subject, message, order_id: order.id, can_reply_in_app: true,
    attachments: [{ mime_type: 'image/webp' }, { mime_type: 'image/webp' }],
  });
  await page.getByRole('button', { name: 'Отправить еще одно обращение' }).click();
  await expect(page.locator('#feedback-message')).toHaveValue('');
  await expect(page.locator('#feedback-order-id')).toHaveValue('');
  await expect(page.locator('#feedback-agreement')).not.toBeChecked();
  expect(consoleErrors.errors).toEqual([]);
});

test('a buyer can paste a public order number and keep the draft after a typo', async ({ customer, consoleErrors }) => {
  const { page, headers } = customer;
  const order = await findOrderFixture(page.request, headers, 'on_delivery', 'paid');
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/feedback');
  await expect(page.locator('#feedback-name')).not.toHaveValue('');
  const field = page.locator('#feedback-order-id');
  const message = 'Пожалуйста, уточните время выдачи ' + Date.now();
  await field.fill(order.order_number + '-ошибка');
  await page.getByRole('combobox', { name: 'Тема обращения' }).selectOption({ index: 1 });
  await page.locator('#feedback-message').fill(message);
  await page.locator('#feedback-agreement').check();
  const submit = page.getByRole('button', { name: 'Отправить обращение' });
  await submit.click();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toBeFocused();
  await expect(page.locator('#feedback-message')).toHaveValue(message);
  await expect(page.locator('#feedback-agreement')).toBeChecked();
  await field.fill('№ ' + order.order_number.toLowerCase());
  await submit.click();
  await expect(page.getByRole('heading', { name: 'Ваше обращение принято!' })).toBeVisible();
  const code = await page.getByText(/^#POB-\d+$/).first().innerText();
  const result = await page.request.get('/api/profile/feedback/' + Number(code.slice(5)), { headers });
  expect(await result.json()).toMatchObject({ message, order_id: order.id, order_number: order.order_number });
  expect(consoleErrors.errors).toEqual([]);
});

test('general support ignores an invalid order link and keeps guest contact validation', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pobeda_cookie_consent', 'accepted'));
  await page.goto('/feedback?order_id=0&topic=receipt');
  await expect(page.locator('#feedback-order-id')).toHaveValue('');
  await expect(page.locator('#feedback-message')).toHaveValue('');
  await page.getByRole('button', { name: 'Отправить обращение' }).click();
  await expect(page.locator('#feedback-email')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('alert').first()).toBeVisible();
});


test('support waits for login before opening a private ticket or a receipt link', async ({ page }) => {
  for (const next of ['/feedback?ticket=42', '/feedback?order_id=42&topic=receipt']) {
    await page.goto(next);
    await expect(page).toHaveURL(/\/login\?/);
    expect(new URL(page.url()).searchParams.get('next')).toBe(next);
    await expect(page.locator('#feedback-name')).toHaveCount(0);
  }
});

test('support clears contact, draft and agreement after a change of account', async ({ customer }) => {
  const { page } = customer;
  await page.goto('/feedback');
  const contact = page.locator('#feedback-name');
  await expect(contact).not.toHaveValue('');
  await contact.fill('Изменённое имя');
  const draft = page.locator('#feedback-message');
  await draft.fill('Текст предыдущего покупателя');
  const consent = page.locator('#feedback-agreement');
  await consent.check();
  await page.evaluate(() => {
    localStorage.removeItem('access_token');
    document.cookie = 'access_token=; path=/; max-age=0';
    window.dispatchEvent(new Event('grocery-auth-changed'));
  });
  await expect(contact).toHaveValue('');
  await expect(draft).toHaveValue('');
  await expect(consent).not.toBeChecked();
});


test('refreshing store topics preserves the chosen subject, draft and photos', async ({ customer }) => {
  const { page } = customer;
  await page.setViewportSize({ width: 360, height: 720 });
  const settings = await (await page.request.get('/api/settings')).json();
  const chosen = 'Вопрос об упаковке';
  let topics = [chosen, 'Другое'];
  await page.route(url => url.pathname === '/api/settings', route => route.fulfill({
    json: { ...settings, mobile_home: { ...settings.mobile_home, support_topics: topics } },
  }));
  await page.goto('/feedback');
  const subject = page.getByRole('combobox', { name: 'Тема обращения' });
  await subject.selectOption({ label: chosen });
  await page.locator('#feedback-message').fill('Состав товара на фото.');
  await page.getByLabel('Прикрепить файлы к обращению').setInputFiles('public/icon-192x192.png');
  topics = ['Проверка качества', 'Другое'];
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(subject.locator('option').filter({ hasText: 'Проверка качества' })).toHaveCount(1);
  await expect(subject).toHaveValue(chosen);
  await expect(page.locator('#feedback-message')).toHaveValue('Состав товара на фото.');
  await expect(page.getByRole('button', { name: 'Просмотреть фото 1' })).toBeVisible();
  await subject.selectOption({ label: 'Другое' });
  await expect(subject.locator('option').filter({ hasText: chosen })).toHaveCount(0);
});

test('a first support photo is reduced before upload and an invalid one preserves the draft', async ({ customer, consoleErrors }) => {
  const { page } = customer;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/feedback');
  const draft = page.locator('#feedback-message');
  await draft.fill('Сверьте, пожалуйста, дату выпуска на упаковке.');
  const input = page.getByLabel('Прикрепить файлы к обращению');
  const camera = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 3000;
    canvas.height = 2000;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#005738';
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg').split(',')[1]!;
  });
  await input.setInputFiles({ name: 'package.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(camera, 'base64') });
  const photo = page.getByRole('button', { name: 'Просмотреть фото 1' }).locator('img');
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate(img => [(img as HTMLImageElement).naturalWidth, (img as HTMLImageElement).naturalHeight]))
    .toEqual([1920, 1280]);
  await input.setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('broken') });
  await expect(page.getByText(/Не удалось открыть фото/)).toBeVisible();
  await expect(photo).toBeVisible();
  await expect(draft).toHaveValue('Сверьте, пожалуйста, дату выпуска на упаковке.');
  await expect(page.getByRole('button', { name: 'Просмотреть фото 2' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Удалить фото package.jpg' }).click();
  await expect(photo).toHaveCount(0);
  expect(consoleErrors.errors).toEqual([]);
});

test('missing subject brings the failing field into view without clearing the album', async ({ customer }) => {
  const { page } = customer;
  await page.setViewportSize({ width: 320, height: 615 });
  await page.goto('/feedback');
  await expect(page.locator('#feedback-name')).not.toHaveValue('');
  const subject = page.getByRole('combobox', { name: 'Тема обращения' });
  await page.locator('#feedback-message').fill('Хочу вернуть товар с повреждённой упаковкой.');
  await page.getByLabel('Прикрепить файлы к обращению').setInputFiles('public/icon-192x192.png');
  await page.locator('#feedback-agreement').check();
  await page.getByRole('button', { name: 'Отправить обращение' }).click();
  await expect(subject).toBeFocused();
  await expect(subject).toBeInViewport({ ratio: 0.9 });
  await expect(subject).toHaveAttribute('aria-invalid', 'true');
  await expect(subject).toHaveAccessibleDescription(/Выберите тему обращения/);
  await subject.selectOption({ index: 1 });
  await expect(subject).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#feedback-agreement')).toBeChecked();
  await expect(page.getByRole('button', { name: 'Просмотреть фото 1' })).toBeVisible();
});
