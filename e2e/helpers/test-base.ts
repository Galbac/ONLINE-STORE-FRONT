import { test as base, expect } from '@playwright/test';

export interface ConsoleErrorTracker {
  errors: string[];
}

export const test = base.extend<{
  consoleErrors: ConsoleErrorTracker;
}>({
  consoleErrors: async ({ page }, use) => {
    const tracker: ConsoleErrorTracker = { errors: [] };
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (
          !text.includes('Failed to load resource') &&
          !text.includes('favicon.ico')
        ) {
          tracker.errors.push(text);
        }
      }
    });

    page.on('pageerror', (err) => {
      tracker.errors.push(err.message);
    });

    await use(tracker);
  },
});

export { expect };
