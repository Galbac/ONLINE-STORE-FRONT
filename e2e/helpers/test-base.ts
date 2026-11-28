import { test as base, expect } from '@playwright/test';
import { isWebKitNavigationCancellation, type TimedConsoleError, type FailedRequest } from './console-errors';

export interface ConsoleErrorTracker {
  errors: string[];
}

export const test = base.extend<{
  consoleErrors: ConsoleErrorTracker;
}>({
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
