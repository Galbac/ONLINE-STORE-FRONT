import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page, context, baseURL }) => {
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token;
  await context.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    if (top !== window || !location.protocol.startsWith('http')) return;
    sessionStorage.setItem('admin_access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
  }, token);
});

const settingsPath = '/api/admin/notifications/settings';

for (const [from, to] of [['/admin', '/admin/dashboard'], ['/admin/delivery', '/admin/delivery/settings']]) {
  test(from + ' redirects before mounting a second admin shell', async ({ page, consoleErrors }) => {
    const path = from + '?store=3';
    const raw = await page.request.get(path, { maxRedirects: 0 });
    expect(raw.status()).toBe(307);
    const location = raw.headers().location;
    if (!location) throw new Error('Missing redirect for ' + from);
    expect(new URL(location, raw.url()).pathname).toBe(to);
    let requests = 0;
    page.on('request', request => {
      if (new URL(request.url()).pathname === settingsPath) requests++;
    });
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    expect(new URL(page.url()).pathname).toBe(to);
    expect(new URL(page.url()).searchParams.get('store')).toBe('3');
    await expect(page.getByRole('main').getByRole('heading', { level: 1 }).first()).toBeVisible();
    expect(requests).toBe(1);
    expect(consoleErrors.errors).toEqual([]);
  });
}

const isOrderPoll = (url: string) => new URL(url).pathname === '/api/admin/orders' && new URL(url).searchParams.get('limit') === '1';

test('hidden admin pages defer background settings and order polling until visible', async ({ page, context, consoleErrors }) => {
  let settingsRequests = 0, orderRequests = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname === settingsPath) settingsRequests++;
    if (isOrderPoll(request.url())) orderRequests++;
  });
  await context.addInitScript(() => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }));
  await page.goto('/admin/users/3');
  await page.waitForLoadState('networkidle');
  expect(settingsRequests).toBe(0);
  expect(orderRequests).toBe(0);
  const settings = page.waitForResponse(r => new URL(r.url()).pathname === settingsPath);
  const orders = page.waitForResponse(r => isOrderPoll(r.url()));
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect((await settings).status()).toBe(200);
  expect((await orders).status()).toBe(200);
  expect(settingsRequests).toBe(1);
  expect(orderRequests).toBe(1);
  expect(consoleErrors.errors).toEqual([]);
});

test('becoming hidden during settings loading prevents a late order poll and visibility resumes it', async ({ page, context, consoleErrors }) => {
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  let seen: () => void = () => {};
  const requested = new Promise<void>(resolve => { seen = resolve; });
  let orderRequests = 0;
  page.on('request', request => { if (isOrderPoll(request.url())) orderRequests++; });
  await context.route('**/api/admin/notifications/settings', async route => { seen(); await gate; await route.continue(); });
  try {
    await page.goto('/admin/users/3');
    await requested;
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const settings = page.waitForResponse(r => new URL(r.url()).pathname === settingsPath);
    release();
    expect(await (await settings).finished()).toBeNull();
    await page.waitForLoadState('networkidle');
    expect(orderRequests).toBe(0);
    const orders = page.waitForResponse(r => isOrderPoll(r.url()));
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect((await orders).status()).toBe(200);
    expect(orderRequests).toBe(1);
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    release();
  }
});
