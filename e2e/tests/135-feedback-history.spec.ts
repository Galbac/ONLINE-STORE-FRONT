import { findOrderFixture } from '../helpers/order-fixture';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('a customer finds the order and the latest message in support from the profile', async ({ customer, consoleErrors }) => {
  const { page, headers } = customer;
  const order = await findOrderFixture(page.request, headers, 'on_delivery', 'paid');
  const message = 'Подскажите, когда приедет заказ? ' + Date.now();
  const created = await page.request.post('/api/profile/feedback', { headers, data: {
    order_id: order.id, name: 'Покупатель', subject: 'Другое', message,
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.goto('/profile');
  await page.getByRole('link', { name: 'Мои обращения', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Мои обращения', exact: true })).toBeVisible();
  const card = page.getByRole('link').filter({ hasText: '#POB-' + String(id).padStart(6, '0') });
  await expect(card).toContainText('Заказ ' + order.order_number);
  await expect(card).toContainText(message);
  await expect(card).not.toContainText('Другое');
  await page.setViewportSize({ width: 320, height: 700 });
  await expect.poll(() => page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  })).toBeLessThanOrEqual(0);
  await card.click();
  await expect(page).toHaveURL(url => url.searchParams.get('ticket') === String(id));
  await expect(page.getByText(message, { exact: true })).toBeVisible();
  const reply = 'Нужна доставка вечером ' + Date.now();
  await page.getByRole('textbox', { name: 'Сообщение поддержке' }).fill(reply);
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(page.getByText(reply, { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Мои обращения', exact: true }).click();
  await expect(card).toContainText(reply);
  await expect(card).not.toContainText(message);
  await page.evaluate(() => {
    localStorage.removeItem('access_token');
    document.cookie = 'access_token=; path=/; max-age=0';
    window.dispatchEvent(new Event('grocery-auth-changed'));
  });
  await expect(card).toHaveCount(0);
  expect(consoleErrors.errors).toEqual([]);
});

for (const staff of [false, true]) {
  test(`${staff ? 'staff' : 'customer'} chat link opens at the latest reply and keeps the reading position on updates`, async ({ customer, baseURL, consoleErrors }) => {
    const { page, headers } = customer;
    const login = await page.request.post('/api/admin/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
    expect(login.status()).toBe(200);
    const admin = await login.json();
    const question = Array.from({ length: 34 }, (_, i) => `Позиция ${i + 1} в заказе`).join('\n');
    const created = await page.request.post('/api/profile/feedback', { headers, data: {
      name: 'Покупатель', subject: 'Другое', message: question,
    } });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    const reply = async (message: string) => {
      const response = await page.request.post(`/api/${staff ? 'profile' : 'admin'}/feedback/${id}/reply`, {
        headers: staff ? headers : { Authorization: 'Bearer ' + admin.access_token },
        data: staff ? { message } : { message, send_email: false },
      });
      expect(response.status()).toBe(200);
    };
    const last = staff ? 'Можно привезти всё вечером?' : 'Можем привезти всё вечером.';
    await reply(last);
    if (staff) {
      await page.context().addCookies([{ name: 'admin_access_token', value: admin.access_token, url: new URL(baseURL!).origin }]);
    }
    await page.setViewportSize({ width: 390, height: 725 });
    await page.goto(`${staff ? '/admin' : ''}/feedback?ticket=${id}`);
    const latest = page.getByText(last, { exact: true });
    await expect(latest).toBeInViewport({ ratio: 1 });
    await expect.poll(() => latest.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(640);
    await expect(page.locator('html')).toHaveAttribute('data-live', '1');
    const first = page.getByText(question, { exact: true });
    await first.evaluate(el => el.scrollIntoView({ block: 'start' }));
    const top = () => first.evaluate(el => el.getBoundingClientRect().top);
    const before = await top();
    await expect(latest).not.toBeInViewport();
    const incoming = staff ? 'Уточните время доставки.' : 'Время доставки с 18 до 20.';
    await reply(incoming);
    await expect(page.getByText(incoming, { exact: true })).toBeAttached({ timeout: 12_000 });
    expect(Math.abs(await top() - before)).toBeLessThan(5);
    expect(consoleErrors.errors).toEqual([]);
  });
}

test('opening previous conversations keeps a draft in the support form', async ({ customer }) => {
  const { page } = customer;
  await page.goto('/feedback');
  const history = page.getByRole('link', { name: 'Мои обращения', exact: true });
  await expect(history).toBeVisible();
  await expect(history).not.toHaveAttribute('target', '_blank');
  const input = page.locator('#feedback-message');
  const draft = 'Проверьте, пожалуйста, мою доставку';
  await input.fill(draft);
  const popup = page.waitForEvent('popup');
  await history.click();
  const opened = await popup;
  await expect(opened.getByRole('heading', { name: 'Мои обращения' })).toBeVisible();
  await opened.close();
  await expect(input).toHaveValue(draft);
});

test('guests go to sign-in before seeing previous support messages', async ({ page }) => {
  await page.goto('/feedback?history=1');
  await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === '/feedback?history=1');
  await expect(page.getByText(/#POB-/)).toHaveCount(0);
});
