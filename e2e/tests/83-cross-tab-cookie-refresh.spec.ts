import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const scenario of [
  { delayedUnauthorized: false, staleCookie: false },
  { delayedUnauthorized: true, staleCookie: false },
  { delayedUnauthorized: false, staleCookie: true },
  { delayedUnauthorized: false, staleCookie: true, staleStorage: true },
  { delayedUnauthorized: true, staleCookie: true, staleStorage: true },
]) {
const { delayedUnauthorized, staleCookie } = scenario;
const staleStorage = 'staleStorage' in scenario;
const delay = [
  delayedUnauthorized && 'late unauthorized response',
  staleStorage ? 'delayed cookie and storage visibility' : staleCookie && 'delayed cookie visibility',
].filter(Boolean).join(' and ');
test(`${delay ? delay + ': ' : ''}two tabs recover invalid access tokens through one cookie refresh and persist both UI actions`, async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(90_000);
  const login = await page.request.post('/api/session/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const auth = await login.json() as { access_token: string; refresh_token: string };
  expect(auth.refresh_token).toBe('');
  const headers = { Authorization: `Bearer ${auth.access_token}` };
  const before = await page.request.get('/api/users/me', { headers });
  expect(before.status()).toBe(200);
  const baseline = (await before.json()).marketing_consent as boolean;
  const stores = await page.request.get('/api/delivery/pickup-points');
  expect(stores.status()).toBe(200);
  const store = (await stores.json()).items[0] as { id: number };
  await context.addCookies([{ name: 'access_token', value: auth.access_token, url: new URL(baseURL!).origin }, { name: 'current_store_id', value: String(store.id), url: new URL(baseURL!).origin }]);
  await context.addInitScript(({ token, store }) => {
    if (!localStorage.getItem('access_token')) localStorage.setItem('access_token', token);
    localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
  }, { token: auth.access_token, store });
  const second = await context.newPage();
  const secondaryErrors: string[] = [];
  second.on('pageerror', error => secondaryErrors.push(error.message));
  second.on('console', message => { if (message.type()==='error' && !message.text().includes('Failed to load resource')) secondaryErrors.push(message.text()); });
  let complete = false;
  const outcomes: unknown[] = [];
  try {
    for (const width of [390, 768, 1440]) {
      expect((await page.request.patch('/api/users/marketing-consent', { headers, data: { marketing_consent: baseline } })).status()).toBe(200);
      for (const tab of [page, second]) {
        await tab.goto('/profile');
        await tab.setViewportSize({ width, height: 1000 });
        await expect(tab.locator('main:visible input[type=checkbox]')).toBeChecked({ checked: baseline });
        await tab.waitForLoadState('networkidle');
        expect(await tab.evaluate(() => typeof navigator.locks?.request)).toBe('function');
      }
      // Reject the first write in each tab at the service boundary. A locally expired
      // credential would be refreshed proactively before either write was attempted.
      const invalid = await page.evaluate(() => localStorage.getItem('access_token'));
      if (!invalid) throw new Error('The customer session is missing');
      if (staleCookie) for (const tab of [page, second]) await tab.evaluate(invalid => {
        let prototype: object | null = document;
        let descriptor: PropertyDescriptor | undefined;
        while (prototype) {
          descriptor = Object.getOwnPropertyDescriptor(prototype, 'cookie');
          if (descriptor?.get && descriptor?.set) break;
          prototype = Object.getPrototypeOf(prototype);
        }
        const read = descriptor?.get, write = descriptor?.set;
        if (!read || !write) throw new Error('Native cookie accessors are required for the visibility delay scenario');
        Object.defineProperty(document, 'cookie', {
          configurable: true,
          get() { return read.call(document).split('; ').map((item: string) => item.startsWith('access_token=') ? 'access_token=' + invalid : item).join('; '); },
          set(value: string) { write.call(document, value); },
        });
      }, invalid);
      if (staleStorage) for (const tab of [page, second]) await tab.evaluate(invalid => {
        const getItem = Storage.prototype.getItem;
        let visibleAt = 0;
        Storage.prototype.getItem = function(key) {
          const value = getItem.call(this, key);
          if (key === 'access_token' && this === localStorage && value && value !== invalid) {
            visibleAt ||= performance.now() + 40;
            if (performance.now() < visibleAt) return invalid;
          }
          return value;
        };
      }, invalid);
      let initialRequests = 0, refreshes = 0;
      const successfulWrites: number[] = [];
      let release!: () => void;
      const bothActions = new Promise<void>(resolve => { release = resolve; });
      let releaseDelayed!: () => void;
      const firstWrite = new Promise<void>(resolve => { releaseDelayed = resolve; });
      let invalidRoutes = 0;
      const onRequest = (request: import('@playwright/test').Request) => {
        if (new URL(request.url()).pathname === '/api/users/marketing-consent' && request.method()==='PATCH' && request.headers().authorization === 'Bearer '+invalid) {
          initialRequests++;
          if (initialRequests===2) release();
        }
      };
      const onResponse = (response: import('@playwright/test').Response) => {
        if (new URL(response.url()).pathname === '/api/users/marketing-consent' && response.request().method()==='PATCH' && response.status()===200) {
          successfulWrites.push(response.status());
          releaseDelayed();
        }
      };
      context.on('request', onRequest);context.on('response', onResponse);
      await context.route('**/api/session/refresh', async route => { refreshes++; await bothActions; await route.continue(); });
      await context.route('**/api/users/marketing-consent', async route => {
        if (route.request().method() === 'PATCH' && route.request().headers().authorization === 'Bearer ' + invalid) {
          if (delayedUnauthorized && ++invalidRoutes === 2) await firstWrite;
          return route.fulfill({ status: 401, json: { detail: 'Сеанс истёк' } });
        }
        return route.continue();
      });
      try {
        await Promise.all([page, second].map(tab => tab.locator('main:visible input[type=checkbox]').click()));
        await expect.poll(() => successfulWrites.length).toBe(2);
        expect(initialRequests).toBe(2);expect(refreshes).toBe(1);
        for (const [index, tab] of [page, second].entries()) {
          await expect(tab.locator('main:visible input[type=checkbox]')).toBeChecked({ checked: !baseline });
          await expect(tab.locator('main:visible [role=alert]')).toHaveCount(0);
          await tab.waitForLoadState('networkidle');
          await expect(tab.locator('html')).toHaveAttribute('data-live', '1');
          await tab.reload();
          await expect(tab.locator('main:visible input[type=checkbox]')).toBeChecked({ checked: !baseline });
          await tab.waitForLoadState('networkidle');
          await expect(tab.locator('html')).toHaveAttribute('data-live', '1');
          await tab.screenshot({ path: testInfo.outputPath(`cross-tab-${width}-${index}.png`), fullPage: true });
        }
        const actual = await page.request.get('/api/users/me', { headers });
        expect(actual.status()).toBe(200);expect((await actual.json()).marketing_consent).toBe(!baseline);
        outcomes.push({ width, tabs: 2, delayed_unauthorized: delayedUnauthorized, delayed_cookie_visibility: staleCookie, delayed_storage_visibility: staleStorage, invalid_access_requests: initialRequests, refresh_requests: refreshes, successful_writes: successfulWrites.length, UI_and_API_persistence: true });
      } finally {
        release();releaseDelayed();await context.unroute('**/api/session/refresh');
        await context.unroute('**/api/users/marketing-consent');
        context.off('request', onRequest);context.off('response', onResponse);
      }
    }
    expect(consoleErrors.errors).toEqual([]);expect(secondaryErrors).toEqual([]);
    complete = true;
  } finally {
    await testInfo.attach('cross-tab-cookie-refresh', { body: JSON.stringify(outcomes), contentType: 'application/json' });
    await page.close();await second.close();
    expect((await context.request.patch('/api/users/marketing-consent', { headers, data: { marketing_consent: baseline } })).status()).toBe(200);
    const logout = await context.request.post('/api/session/logout', { headers, data: {} });
    if (complete) expect(logout.status()).toBe(200);
  }
});
}

for (const stage of ['late 401', 'refresh success', 'refresh error'] as const) {
test(stage + ' never replays a profile change after switching to a different customer', async ({ customer, context, consoleErrors }) => {
  const { page } = customer;
  const next = await page.request.post('/api/auth/login', { data: { login: '+79990000001', password: 'StrongPassword123' } });
  expect(next.status()).toBe(200);
  const auth = await next.json() as { access_token: string; refresh_token: string };
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let attempts = 0;
  let refreshes = 0;
  try {
    await page.goto('/profile');
    const original = await page.evaluate(() => {
      document.cookie = 'grocery_session=1; path=/';
      return localStorage.getItem('access_token');
    });
    expect(Boolean(original)).toBe(true);
    await context.route('**/api/session/refresh', async route => {
      refreshes++;
      await pending;
      await route.fulfill(stage === 'refresh success'
        ? { status: 200, json: { access_token: original, refresh_token: '' } }
        : { status: 401, json: { detail: 'Сессия истекла' } });
    });
    const consent = page.locator('main:visible input[type=checkbox]');
    await expect(consent).toBeVisible();
    await page.waitForLoadState('networkidle');
    const baseline = await consent.isChecked();
    await context.route('**/api/users/marketing-consent', async route => {
      attempts++;
      if (stage === 'late 401') await pending;
      await route.fulfill({ status: 401, json: { detail: 'Сессия истекла' } });
    });
    await consent.click();
    await expect.poll(() => stage === 'late 401' ? attempts : refreshes).toBe(1);
    await page.evaluate(token => {
      localStorage.setItem('access_token', token);
      document.cookie = 'access_token=' + token + '; path=/';
    }, auth.access_token);
    release();
    const alert = page.locator('main:visible [role=alert]');
    await expect(alert).toBeVisible();
    await expect(alert).toContainText('Аккаунт изменился. Обновите страницу.');
    await expect(consent).toBeChecked({ checked: baseline });
    expect(attempts).toBe(1);
    expect(refreshes).toBe(stage === 'late 401' ? 0 : 1);
    expect(await page.evaluate(token => localStorage.getItem('access_token') === token && document.cookie.includes('access_token=' + token), auth.access_token)).toBe(true);
    await expect(page).toHaveURL(/\/profile$/);
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    release();
    const logout = await context.request.post('/api/auth/logout', { headers: { Authorization: 'Bearer ' + auth.access_token }, data: { refresh_token: auth.refresh_token } });
    expect(logout.status()).toBe(200);
  }
});
}
