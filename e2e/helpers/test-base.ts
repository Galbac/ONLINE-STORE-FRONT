import { test as base, expect, type Page } from '@playwright/test';
import { isWebKitNavigationCancellation, type TimedConsoleError, type FailedRequest } from './console-errors';

export interface ConsoleErrorTracker {
  errors: string[];
}

export const test = base.extend<{
  consoleErrors: ConsoleErrorTracker;
  regularPriceCategoryId: number;
  customer: { page: Page; storeId: number; headers: Record<string, string> };
}>({
  customer: async ({ page, context, baseURL }, runFixture) => {
    const login = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
    expect(login.status()).toBe(200);
    const auth = await login.json() as { access_token: string; refresh_token: string };
    const Authorization = 'Bearer ' + auth.access_token;
    try {
      const points = await page.request.get('/api/delivery/pickup-points?only_active=true');
      expect(points.status()).toBe(200);
      const store = (await points.json()).items[0];
      expect(store.id).toBeGreaterThan(0);
      const url = new URL(baseURL!).origin;
      await context.addCookies([
        { name: 'access_token', value: auth.access_token, url },
        { name: 'current_store_id', value: String(store.id), url },
      ]);
      await context.addInitScript(({ token, store }) => {
        localStorage.setItem('access_token', token);
        localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
        localStorage.setItem('pobeda_cookie_consent', 'accepted');
        localStorage.setItem('pwa_dismissed', String(Date.now()));
      }, { token: auth.access_token, store });
      await runFixture({ page, storeId: store.id, headers: { Authorization, 'X-Store-Id': String(store.id) } });
    } finally {
      const logout = await context.request.post('/api/auth/logout', { headers: { Authorization }, data: { refresh_token: auth.refresh_token } });
      expect(logout.status()).toBe(200);
    }
  },
  regularPriceCategoryId: async ({ request }, runFixture) => {
    // The seeded fruit category has a 10% promotion. These products need their exact store price.
    // The first test product may be the only item in this category.
    const response = await request.get('/api/categories?include_empty=true');
    expect(response.status()).toBe(200);
    const category = (await response.json()).items.find((item: { slug: string }) => item.slug === 'ovoshchi');
    expect(category?.id).toBeGreaterThan(0);
    await runFixture(category.id);
  },
  consoleErrors: async ({ page, browserName }, runFixture, testInfo) => {
    const consoleEvents: TimedConsoleError[] = [];
    const pageErrors: string[] = [];
    const pageErrorEvents: TimedConsoleError[] = [];
    const failures: FailedRequest[] = [];
    const navigations: number[] = [];
    const isCancellation = (event: TimedConsoleError) => browserName === 'webkit' && isWebKitNavigationCancellation(event, failures, navigations);
    const tracker: ConsoleErrorTracker = {
      get errors() { return [...consoleEvents.filter(event => !isCancellation(event)).map(event => event.text), ...pageErrors]; },
    };
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations.push(Date.now()); });
    page.on('requestfailed', request => failures.push({ url: request.url(), error: request.failure()?.errorText ?? '', at: Date.now(), prefetch: request.headers()['next-router-prefetch'] === '1' }));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (
          !text.includes('Failed to load resource') &&
          !text.includes('favicon.ico')
        ) {
          consoleEvents.push({ text, at: Date.now() });
        }
      }
    });

    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
      pageErrorEvents.push({ text: err.message, at: Date.now() });
    });

    await runFixture(tracker);
    if (pageErrorEvents.length) await testInfo.attach('browser-page-error-diagnostics', {
      body: JSON.stringify({ errors: pageErrorEvents, failedRequests: failures, navigations }, null, 2),
      contentType: 'application/json',
    });
    if (consoleEvents.length) await testInfo.attach('browser-console-diagnostics', {
      body: JSON.stringify({ console: consoleEvents, failedRequests: failures, navigations }, null, 2),
      contentType: 'application/json',
    });
    const cancellations = consoleEvents.filter(isCancellation);
    if (cancellations.length) await testInfo.attach('webkit-navigation-cancellations', {
      body: JSON.stringify({ console: cancellations, requests: failures, navigations }, null, 2),
      contentType: 'application/json',
    });
  },
});

export { expect };
