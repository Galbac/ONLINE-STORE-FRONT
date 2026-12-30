import { readFile } from 'node:fs/promises';
import { findOrderFixture } from '../helpers/order-fixture';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('buyer and store open a private photo and keep a draft through incoming replies', async ({ customer, browser, baseURL }) => {
  test.setTimeout(80_000);
  if (!baseURL) throw new Error('Playwright baseURL is required');
  const { page, headers } = customer;
  const order = await findOrderFixture(page.request, headers, 'on_delivery', 'paid');
  const photo = await readFile('public/icon-192x192.png');
  const created = await page.request.post('/api/profile/feedback', { headers, data: {
    order_id: order.id, name: 'Покупатель', subject: 'Качество продуктов', message: 'Уточните, пожалуйста, дату поставки',
    attachments: [{ filename: 'photo.png', mime_type: 'image/png', content_base64: photo.toString('base64') }],
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  const staff = await browser.newPage({ baseURL, viewport: page.viewportSize(), serviceWorkers: 'block' });
  const login = await staff.request.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const auth = await login.json();
  try {
    await staff.context().addCookies([{ name: 'admin_access_token', value: auth.access_token, url: new URL(baseURL).origin }]);
    for (const [actor, prefix] of [[page, ''], [staff, '/admin']] as const) {
      await actor.goto(prefix + '/feedback?ticket=' + id);
      await actor.getByRole('button', { name: 'Открыть фото 1' }).click();
      const viewer = actor.getByRole('dialog', { name: 'Просмотр фотографии 1' });
      await expect(viewer).toBeVisible();
      const image = viewer.getByRole('img', { name: 'Фото 1', exact: true });
      await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      await viewer.getByRole('button', { name: 'Закрыть фотографию' }).click();
      await expect(viewer).toHaveCount(0);
      await actor.getByRole('button', { name: 'Скрыть фото' }).click();
    }
    await staff.getByRole('button', { name: 'Ответить клиенту' }).click();
    const message = 'Новая поставка ожидается в пятницу';
    const answer = staff.getByRole('textbox', { name: 'Ответ клиенту' });
    await answer.fill(message);
    for (const [actor, target] of [[staff, '/admin/orders/'], [page, '/profile/orders/']] as const) {
      const link = actor.getByRole('link', { name: 'Открыть заказ ' + order.order_number });
      await expect(link).toHaveAttribute('href', target + order.id);
      const popup = actor.waitForEvent('popup');
      await link.click();
      const details = await popup;
      await expect(details).toHaveURL(url => url.pathname === target + order.id);
      await expect(details.getByText(order.order_number, { exact: false }).filter({ visible: true }).first()).toBeVisible();
      await details.close();
      await actor.bringToFront();
    }
    await expect(answer).toHaveValue(message);
    const input = page.getByRole('textbox', { name: 'Сообщение поддержке' });
    await input.fill('Интересует доставка после обеда');
    await page.getByRole('button', { name: 'Отправить', exact: true }).click();
    await expect(staff.getByText('Интересует доставка после обеда', { exact: true })).toBeVisible({ timeout: 12_000 });
    await expect(answer).toHaveValue(message);
    await input.fill('Хорошо, спасибо');
    await staff.getByRole('button', { name: 'Отправить ответ' }).click();
    await expect(page.getByText(message, { exact: true })).toBeVisible({ timeout: 12_000 });
    await expect(input).toHaveValue('Хорошо, спасибо');
    await expect(page.getByText('Решено', { exact: true })).toBeVisible();
    const hint = page.getByText(/Если остались вопросы, напишите здесь/);
    await expect(hint).toBeVisible();
    await input.fill('Ещё вопрос. Можно забрать заказ утром?');
    await page.getByRole('button', { name: 'Отправить', exact: true }).click();
    await expect(staff.getByText('Ещё вопрос. Можно забрать заказ утром?', { exact: true })).toBeVisible({ timeout: 12_000 });
    await expect(hint).toHaveCount(0);
    await expect(page.getByText('Обращение принято', { exact: true })).toBeVisible();
    const record = await page.request.get('/api/profile/feedback/' + id, { headers });
    expect((await record.json()).replies.map(({ from_support }: { from_support: boolean }) => from_support)).toEqual([false, true, false]);
  } finally {
    await staff.request.post('/api/admin/auth/logout', { headers: { Authorization: 'Bearer ' + auth.access_token }, data: { refresh_token: auth.refresh_token } });
    await staff.close();
  }
});
