import { openAdminSection } from '../helpers/admin-section';
import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('maximum address fields remain visible inside customer and admin cards', async ({ page, context, baseURL }) => {
  test.setTimeout(90_000);
  const customerLogin = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  const adminLogin = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(customerLogin.status()).toBe(200);
  expect(adminLogin.status()).toBe(200);
  const customer = (await customerLogin.json()).access_token;
  const admin = (await adminLogin.json()).access_token;
  const headers = { Authorization: `Bearer ${customer}` };
  const original = (await (await page.request.get('/api/profile/addresses', { headers })).json()).items;
  const originalDefault = original.find((a: { is_default: boolean }) => a.is_default)?.id;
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
  const data = {
    title: 'А'.repeat(100), city: 'Г'.repeat(100), street: 'У'.repeat(150), house: 'Д'.repeat(50),
    building: 'КОРПУС17', apartment: 'К'.repeat(50), entrance: 'П'.repeat(50), floor: 'Э'.repeat(50),
    intercom: 'ДОМОФОН51', comment: 'О'.repeat(500), is_default: false,
  };
  let id: number | undefined;
  try {
    const response = await page.request.post('/api/profile/addresses', { headers, data });
    expect(response.status()).toBe(201);
    const saved = await response.json();
    id = saved.id;
    expect(saved).toMatchObject({ ...data, is_default: saved.is_default });
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const route of ['/profile/addresses', '/admin/users/3']) {
        await page.goto(route);
        if (route.startsWith('/admin/')) await openAdminSection(page, 'Адреса');
        const card = page.locator(route === '/profile/addresses' ? '[role="dialog"] article' : 'main article').filter({ hasText: data.street });
        await expect(card).toHaveCount(1);
        await expect(card).toContainText(data.building);
        await expect(card).toContainText(data.intercom);
        await expect(card).toContainText(data.comment);
        expect(await card.evaluate(element => {
          const box = element.getBoundingClientRect();
          return box.left >= 0 && box.right <= innerWidth + 1 && element.scrollWidth <= element.clientWidth + 1
            && [...element.querySelectorAll('p,span,h3')].every(child => {
              const rect = child.getBoundingClientRect();
              return rect.left >= box.left - 1 && rect.right <= box.right + 1 && child.scrollWidth <= child.clientWidth + 1;
            });
        })).toBe(true);
      }
    }
  } finally {
    if (id) expect((await page.request.delete(`/api/profile/addresses/${id}`, { headers })).status()).toBe(200);
    if (originalDefault) expect((await page.request.patch(`/api/profile/addresses/${originalDefault}`, { headers, data: { is_default: true } })).status()).toBe(200);
  }
});
