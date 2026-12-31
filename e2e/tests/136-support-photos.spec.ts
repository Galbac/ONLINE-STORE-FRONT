import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });
const icon = 'public/icon-192x192.png';
const second = 'public/brand-emblem.png';
const picker = (page: Page) => page.locator('input[aria-label="Фотографии к сообщению"]');
const send = (page: Page) => page.getByRole('button', { name: 'Отправить', exact: true });
const open = (page: Page, n: number) => page.getByRole('button', { name: 'Открыть фото ' + n, exact: true });

async function ticket({ page, headers }: { page: Page; headers: Record<string, string> }) {
  const res = await page.request.post('/api/profile/feedback', { headers, data: {
    name: 'Покупатель', subject: 'Другое', message: 'Подскажите, какой товар мне привезли?',
  } });
  expect(res.status()).toBe(201);
  return (await res.json()).id as number;
}

test('buyer sends an album without a caption, staff replies with photos and text in the private chat', async ({ customer, browser, baseURL, consoleErrors }) => {
  test.setTimeout(85_000);
  if (!baseURL) throw new Error('Missing baseURL');
  const { page, headers } = customer;
  const id = await ticket(customer);
  const staff = await browser.newPage({ baseURL, viewport: { width: 360, height: 820 }, serviceWorkers: 'block' });
  const login = await staff.request.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const auth = await login.json();
  const urls: URL[] = [];
  staff.on('request', request => {
    if (request.url().includes('/attachments/')) urls.push(new URL(request.url()));
  });
  try {
    await staff.context().addCookies([{ name: 'admin_access_token', value: auth.access_token, url: new URL(baseURL).origin }]);
    await staff.goto('/admin/feedback?ticket=' + id);
    await staff.getByRole('button', { name: 'Ответить клиенту' }).click();
    const caption = 'Прислали фото этикетки. Проверьте, пожалуйста.';
    await staff.getByRole('textbox', { name: 'Ответ клиенту' }).fill(caption);
    await picker(staff).setInputFiles(icon);
    await expect(staff.getByText(/Фотографии останутся в чате/)).toBeVisible();
    await expect(staff.getByRole('checkbox', { name: 'Отправить копию на почту' })).toHaveCount(0);

    await page.setViewportSize({ width: 320, height: 735 });
    await page.goto('/feedback?ticket=' + id);
    await expect(send(page)).toBeDisabled();
    await picker(page).setInputFiles({ name: 'not-a-photo.png', mimeType: 'image/png', buffer: Buffer.from('test') });
    await expect(page.getByText(/Не удалось открыть фото/)).toBeVisible();
    await picker(page).setInputFiles([icon, icon, icon, icon]);
    await expect(page.getByText(/до трёх фотографий/)).toBeVisible();
    await picker(page).setInputFiles([icon, second, icon]);
    await page.getByRole('button', { name: 'Убрать фото 3' }).click();
    await expect(page.getByRole('button', { name: 'Ещё фото' })).toBeVisible();
    await picker(page).setInputFiles(icon);
    await page.getByRole('button', { name: 'Посмотреть фото 2' }).click();
    const dialog = page.getByRole('dialog', { name: /Просмотр фотографии/ });
    await expect(dialog).toContainText('2 из 3');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    const staffEditor = staff.getByRole('textbox', { name: 'Ответ клиенту' });
    await staffEditor.focus();
    await staffEditor.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await send(page).click();
    await expect(open(page, 3)).toBeVisible();
    await expect(open(staff, 3)).toBeVisible({ timeout: 12_000 });
    await expect(staffEditor).toHaveValue(caption);
    await expect(staffEditor).toBeFocused();
    await expect(staffEditor).toBeInViewport({ ratio: 1 });
    await expect(staff.getByRole('button', { name: 'Убрать фото 1' })).toBeVisible();
    await open(staff, 1).scrollIntoViewIfNeeded();
    await expect.poll(() => urls.length).toBeGreaterThan(0);
    expect(urls.every(url => url.searchParams.get('preview') === 'true')).toBe(true);
    const thumbnail = open(staff, 1).locator('img');
    await expect(thumbnail).toBeVisible();
    const preview = await thumbnail.getAttribute('src');
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await staff.route(
      url => url.pathname.startsWith('/api/admin/feedback/' + id + '/attachments/') && !url.search,
      async route => {
        await gate;
        await route.fulfill({ status: 503, body: '' });
      }, { times: 1 },
    );
    const viewer = staff.getByRole('dialog', { name: /Просмотр фотографии/ });
    try {
      await open(staff, 1).click();
      await expect(viewer.getByRole('img', { name: 'Фото 1' })).toHaveAttribute('src', preview!);
      await expect(viewer.getByRole('link', { name: 'Скачать фото' })).toHaveCount(0);
    } finally {
      release();
    }
    await expect(viewer.getByRole('alert')).toContainText('Не удалось загрузить фото');
    await viewer.getByRole('button', { name: 'Повторить' }).click();
    const firstImage = viewer.getByRole('img', { name: 'Фото 1' });
    await expect(firstImage).toBeVisible();
    await expect(firstImage).not.toHaveAttribute('src', preview!);
    await viewer.getByRole('button', { name: 'Увеличить фото' }).click();
    await viewer.getByRole('button', { name: 'Вернуть исходный размер' }).click();
    await staff.keyboard.press('ArrowRight');
    await expect(viewer).toContainText('2 из 3');
    await viewer.getByRole('button', { name: 'Следующее фото' }).click();
    await expect(viewer).toContainText('3 из 3');
    await expect(viewer.getByRole('link', { name: 'Скачать фото' })).toHaveAttribute('download', /\.webp$/);
    expect(urls.some(url => !url.search)).toBe(true);
    await viewer.getByRole('button', { name: 'Закрыть фотографию' }).click();
    await open(staff, 1).click();
    await expect(firstImage).toBeVisible();
    await staff.mouse.move(200, 410);
    await staff.mouse.down();
    await staff.mouse.move(74, 409, { steps: 6 });
    await staff.mouse.up();
    await expect(viewer).toContainText('2 из 3');
    await expect(viewer.getByRole('img', { name: 'Фото 2' })).toBeVisible();
    await staff.mouse.move(178, 385);
    await staff.mouse.down();
    await staff.mouse.move(176, 584, { steps: 6 });
    await staff.mouse.up();
    await expect(viewer).toHaveCount(0);
    const buyerEditor = page.getByRole('textbox', { name: 'Сообщение поддержке' });
    const draft = 'Ещё уточняю по фото';
    await buyerEditor.fill(draft);
    await buyerEditor.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await staff.getByRole('button', { name: 'Отправить ответ' }).click();
    await expect(page.getByText(caption, { exact: true })).toBeVisible({ timeout: 12_000 });
    await expect(buyerEditor).toHaveValue(draft);
    await expect(buyerEditor).toBeFocused();
    await expect(buyerEditor).toBeInViewport({ ratio: 1 });
    await expect(open(page, 1)).toHaveCount(2);
    await open(page, 1).last().click();
    await expect(dialog.getByRole('img', { name: 'Фото 1' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Закрыть фотографию' }).click();
    const record = await page.request.get('/api/profile/feedback/' + id, { headers });
    const { replies, attachments } = await record.json();
    expect(attachments).toHaveLength(0);
    expect(replies).toHaveLength(2);
    expect(replies[0].message).toBe('');
    expect(replies[0].attachments).toHaveLength(3);
    expect(replies[1].attachments).toHaveLength(1);
    for (const photo of [...replies[0].attachments, ...replies[1].attachments]) {
      expect(photo.mime_type).toBe('image/webp');
      const result = await page.request.get('/api/profile/feedback/' + id + '/attachments/' + photo.id, { headers });
      expect(result.status()).toBe(200);
      expect((await result.body()).subarray(8, 12).toString()).toBe('WEBP');
    }
    for (const actor of [staff, page]) {
      expect(await actor.evaluate(() => {
        const root = document.documentElement;
        return root.scrollWidth - root.clientWidth;
      })).toBeLessThanOrEqual(0);
    }
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    await staff.request.post('/api/admin/auth/logout', { headers: { Authorization: 'Bearer ' + auth.access_token }, data: { refresh_token: auth.refresh_token } });
    await staff.close();
  }
});

for (const staff of [false, true]) {
  test(`${staff ? 'staff' : 'customer'} keeps the editor and retry button visible after an incoming photo and a disconnect`, async ({ customer, baseURL }) => {
    const { page, headers } = customer;
    const id = await ticket(customer);
    const login = await page.request.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
    expect(login.status()).toBe(200);
    const admin = await login.json();
    const authorization = { Authorization: 'Bearer ' + admin.access_token };
    try {
      if (staff) {
        await page.context().addCookies([{ name: 'admin_access_token', value: admin.access_token, url: new URL(baseURL!).origin }]);
      }
      let disconnect!: () => Promise<void>;
      await page.routeWebSocket('**/api/ws*', ws => {
        const backend = ws.connectToServer();
        ws.onMessage(raw => {
          if (JSON.parse(raw.toString()).support === (staff ? 'staff_reply' : 'reply')) {
            disconnect = () => ws.close({ code: 1000 });
          } else backend.send(raw);
        });
      });
      await page.setViewportSize({ width: 390, height: 620 });
      await page.goto(`${staff ? '/admin' : ''}/feedback?ticket=${id}`);
      await expect(page.locator('html')).toHaveAttribute('data-live', '1');
      if (staff) await page.getByRole('button', { name: 'Ответить клиенту' }).click();
      const editor = page.getByRole('textbox', { name: staff ? 'Ответ клиенту' : 'Сообщение поддержке' });
      const draft = 'Ещё уточняю про упаковку';
      await editor.fill(draft);
      await editor.evaluate(el => el.scrollIntoView({ block: 'center' }));
      await expect(editor).toBeInViewport({ ratio: 1 });
      const photo = { filename: 'label.png', mime_type: 'image/png', content_base64: readFileSync(icon, 'base64') };
      const message = 'Сверьте, пожалуйста, эмблему магазина и изображение на упаковке.';
      const res = await page.request.post(`/api/${staff ? 'profile' : 'admin'}/feedback/${id}/reply`, {
        headers: staff ? headers : authorization,
        data: { message, attachments: [photo], ...(!staff && { send_email: false }) },
      });
      expect(res.status()).toBe(200);
      await expect(page.getByText(message, { exact: true })).toBeAttached({ timeout: 12_000 });
      const submit = page.getByRole('button', { name: staff ? 'Отправить ответ' : 'Отправить', exact: true });
      await expect(submit).toBeEnabled();
      await expect(submit.locator('svg.lucide-send')).toBeVisible();
      const size = await submit.boundingBox();
      expect(size?.width).toBe(48);
      expect(size?.height).toBe(48);
      await expect(editor).toHaveValue(draft);
      await expect(editor).toBeFocused();
      await expect(editor).toBeInViewport({ ratio: 1 });
      await expect.poll(() => editor.evaluate(el => {
        const box = el.getBoundingClientRect();
        return document.elementFromPoint(box.left + 10, box.bottom - 8) === el;
      })).toBe(true);
      await expect.poll(() => submit.evaluate(el => {
        const box = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.left + 16, box.bottom - 12));
      })).toBe(true);

      // The retry button should stay above the fixed tabs when the error appears.
      await submit.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().bottom - innerHeight + 96));
      await submit.click();
      const busy = page.locator('button[aria-busy="true"]').filter({ has: page.locator('.lucide-loader-circle') });
      await expect(busy).toBeDisabled();
      await expect.poll(() => typeof disconnect).toBe('function');
      await disconnect();
      await expect(page.getByText(/Соединение прервано/)).toBeVisible();
      await expect(editor).toHaveValue(draft);
      await expect(submit).toBeEnabled();
      await expect.poll(() => submit.evaluate(el => {
        const box = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.left + box.width / 2, box.bottom - 2));
      })).toBe(true);
    } finally {
      await page.request.post('/api/admin/auth/logout', { headers: authorization, data: { refresh_token: admin.refresh_token } });
    }
  });
}

test('a lost acknowledgement preserves the photo draft and resending stores one reply', async ({ customer }) => {
  const { page, headers } = customer;
  const id = await ticket(customer);
  const keys: string[] = [];
  let lost: number | undefined;
  await page.routeWebSocket('**/api/ws*', ws => {
    const backend = ws.connectToServer();
    ws.onMessage(message => {
      const frame = JSON.parse(message.toString());
      if (frame.support === 'reply') {
        keys.push(frame.data.client_message_id);
        if (keys.length === 1) lost = frame.request_id;
      }
      backend.send(message);
    });
    backend.onMessage(message => {
      const frame = JSON.parse(message.toString());
      if (lost !== undefined && frame.request_id === lost && frame.data) {
        ws.send(JSON.stringify({ request_id: lost, error: 'Ответ сервера потерян' }));
        lost = undefined;
      } else ws.send(message);
    });
  });
  await page.goto('/feedback?ticket=' + id);
  await picker(page).setInputFiles(icon);
  await send(page).click();
  await expect(page.getByText('Ответ сервера потерян')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Убрать фото 1' })).toBeVisible();
  await send(page).click();
  await expect(page.getByRole('button', { name: 'Убрать фото 1' })).toHaveCount(0);
  await expect(open(page, 1)).toHaveCount(1);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[0]).toEqual(keys[1]);
  const record = await page.request.get('/api/profile/feedback/' + id, { headers });
  expect((await record.json()).replies).toHaveLength(1);
  await page.getByRole('link', { name: 'Мои обращения', exact: true }).click();
  await expect(page.getByRole('link').filter({ hasText: '#POB-' + String(id).padStart(6, '0') })).toContainText('Фотография');
});

test('a reconnected buyer sees missed messages and keeps the unsent photo and caption', async ({ customer, consoleErrors }) => {
  const { page, headers } = customer;
  const id = await ticket(customer);
  let disconnect!: () => Promise<void>;
  let restored!: () => void;
  const network = new Promise<void>(resolve => { restored = resolve; });
  let sockets = 0;
  await page.routeWebSocket('**/api/ws*', async ws => {
    if (++sockets > 1) await network;
    ws.connectToServer();
    disconnect = () => ws.close({ code: 1000 });
  });
  await page.goto('/feedback?ticket=' + id);
  const input = page.getByRole('textbox', { name: 'Сообщение поддержке' });
  const caption = 'Фото коробки с датой производства';
  await input.fill(caption);
  await picker(page).setInputFiles(icon);
  const remove = page.getByRole('button', { name: 'Убрать фото 1' });
  await expect(remove).toBeVisible();
  const update = 'Дополнение с другого устройства.';
  try {
    await disconnect();
    await expect(page.locator('html')).not.toHaveAttribute('data-live', '1');
    const response = await page.request.post('/api/profile/feedback/' + id + '/reply', { headers, data: { message: update } });
    expect(response.status()).toBe(200);
    await expect(page.getByText(update, { exact: true })).toHaveCount(0);
  } finally {
    restored();
  }
  await expect(page.getByText(update, { exact: true })).toBeVisible({ timeout: 12_000 });
  expect(sockets).toBeGreaterThan(1);
  await expect(input).toHaveValue(caption);
  await expect(remove).toBeVisible();
  await send(page).click();
  await expect(open(page, 1)).toHaveCount(1);
  await expect(remove).toHaveCount(0);
  const record = await page.request.get('/api/profile/feedback/' + id, { headers });
  expect((await record.json()).replies.map((r: { message: string }) => r.message)).toEqual([update, caption]);
  expect(consoleErrors.errors).toEqual([]);
});
