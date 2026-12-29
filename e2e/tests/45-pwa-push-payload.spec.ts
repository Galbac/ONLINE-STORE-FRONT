import { runInNewContext } from 'node:vm';
import { test, expect } from '../helpers/test-base';

test('the deployed service worker displays valid push payloads and safely handles JSON primitives', async ({ request }) => {
  const response = await request.get('/sw.js');
  expect(response.status()).toBe(200);
  const handlers = new Map<string, (event: unknown) => void>();
  const notifications: { title: string; options: { body: string; data: { url: string } } }[] = [];
  runInNewContext(await response.text(), {
    self: {
      location: { origin: 'https://store.example' },
      addEventListener: (name: string, handler: (event: unknown) => void) => handlers.set(name, handler),
      registration: { showNotification: async (title: string, options: typeof notifications[number]['options']) => { notifications.push({ title, options }); } },
    },
    URL,
  });
  for (const [raw, expectedTitle, expectedBody, expectedUrl] of [
    [JSON.stringify({ title: 'Заказ обновлён', body: 'Можно получать', url: '/profile/orders/7' }), 'Заказ обновлён', 'Можно получать', '/profile/orders/7'],
    [JSON.stringify({ title: 'Заходите на дегустацию', body: 'В 14:00 в субботу', data: { url: '/profile/notifications?notice=23' } }), 'Заходите на дегустацию', 'В 14:00 в субботу', '/profile/notifications?notice=23'],
    ['Обычный текст', 'Победа', 'Обычный текст', '/profile/notifications'],
    ['"JSON строка"', 'Победа', 'JSON строка', '/profile/notifications'],
    ...['null', '[]', '42', 'true', '{}'].map(raw => [raw, 'Победа', '', '/profile/notifications']),
  ]) {
    const pending: Promise<unknown>[] = [];
    handlers.get('push')!({ data: { json: () => JSON.parse(raw!), text: () => raw }, waitUntil: (task: Promise<unknown>) => pending.push(task) });
    await Promise.all(pending);
    expect(notifications.at(-1)).toMatchObject({ title: expectedTitle, options: { body: expectedBody, data: { url: expectedUrl } } });
  }
  expect(notifications).toHaveLength(9);
});
