import { test, expect } from '../helpers/test-base';
import type { Locator, Page } from '@playwright/test';
import { getSafeInternalPath } from '../../src/shared/lib/safe-redirect';

test.use({ serviceWorkers: 'block' });

async function login(page: Page) {
  await page.goto('/login?mode=form&next=/profile');
  await page.getByLabel('Номер телефона', { exact: true }).fill('+79990000003');
  await page.getByLabel('Пароль', { exact: true }).fill('StrongPassword123');
  await page.locator('button[type="submit"]:visible').click();
  await page.waitForURL(url => url.pathname === '/profile');
}

async function checkFocus(page: Page, trigger: Locator, title: string) {
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: title, exact: true });
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
  const controls = await dialog.locator('a[href]:visible, button:visible:not(:disabled), input:visible:not(:disabled), select:visible:not(:disabled)').count();
  for (const key of [...Array<string>(Math.max(24, controls * 2 + 2)).fill('Tab'), ...Array<string>(12).fill('Shift+Tab')]) {
    await page.keyboard.press(key);
    expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
}

test('profile dialogs trap keyboard focus and restore their trigger', async ({ page, consoleErrors }) => {
  await login(page);
  await checkFocus(page, page.getByRole('button', { name: 'Удалить аккаунт', exact: true }), 'Удаление аккаунта');
  await checkFocus(page, page.getByRole('button', { name: 'Добавить адрес', exact: true }).first(), 'Новый адрес доставки');
  expect(consoleErrors.errors).toEqual([]);
});

test('login redirects accept internal paths and reject external authorities', () => {
  for (const value of ['https://evil.example', '//evil.example', '/\\evil.example', '/\n/evil.example', 'javascript:alert(1)', null]) {
    expect(getSafeInternalPath(value, '/profile')).toBe('/profile');
  }
  expect(getSafeInternalPath('/profile/orders?status=new#list', '/')).toBe('/profile/orders?status=new#list');
});

async function loginStaff(page: Page) {
  await page.goto('/admin/login');
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
  await page.locator('[name=login]:visible').fill('+79990000001');
  await page.locator('[name=password]:visible').fill('StrongPassword123');
  await page.locator('[type=submit]:visible').click();
  await page.waitForURL(url => url.pathname === '/admin/dashboard');
}

test('admin navigation supports keyboard operation and releases the mobile focus trap', async ({ page, isMobile }) => {
  await loginStaff(page);
  if (isMobile) {
    const trigger = page.getByRole('button', { name: 'Открыть меню навигации', exact: true });
    await checkFocus(page, trigger, 'Навигация админки');
    await trigger.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('dialog', { name: 'Навигация админки', exact: true });
    await menu.getByRole('link', { name: 'Заказы', exact: true }).focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(url => url.pathname === '/admin/orders');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
  } else {
    const orders = page.getByRole('navigation', { name: 'Разделы админки' }).getByRole('link', { name: 'Заказы', exact: true });
    await orders.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(url => url.pathname === '/admin/orders');
    expect(await page.getByRole('complementary', { name: 'Навигация админки' }).getAttribute('inert')).toBeNull();
  }
});

test('admin menu recovers a stalled transition to orders after one Enter', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginStaff(page);
  await page.getByRole('button', { name: 'Открыть меню навигации' }).click();
  const menu = page.getByRole('dialog', { name: 'Навигация админки' });
  const orders = menu.getByRole('link', { name: 'Заказы', exact: true });
  await orders.focus();
  await page.evaluate(() => {
    const original = window.fetch;
    window.fetch = async function (input, init) {
      const response = await original.call(window, input, init);
      const headers = new Headers(init?.headers);
      if (response.url && new URL(response.url).pathname === '/admin/orders' &&
        headers.get('rsc') === '1' && !headers.has('next-router-prefetch')) {
        window.fetch = original;
        return new Promise<Response>(() => {});
      }
      return response;
    };
  });
  await page.keyboard.press('Enter');
  await expect(menu.getByRole('status', { name: 'Открываем раздел' })).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname === '/admin/orders', { timeout: 9000 });
  await expect(menu).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Открыть меню навигации' })).toHaveAttribute('aria-expanded', 'false');
});

test('loyalty API failure shows an error and retry instead of an invented balance', async ({ page }) => {
  await login(page);
  const loyalty = (url: URL) => url.pathname === '/api/profile/loyalty';
  await page.route(loyalty, route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Бонусный счёт временно недоступен' }) }));
  await page.goto('/profile/loyalty');
  await expect(page.locator('main [role="alert"]')).toContainText('Бонусный счёт временно недоступен');
  await expect(page.getByText('Базовый', { exact: true })).toHaveCount(0);
  await page.unroute(loyalty);
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/profile/loyalty');
  await page.getByRole('button', { name: 'Повторить загрузку', exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(page.locator('main [role="alert"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Повторить загрузку', exact: true })).toHaveCount(0);
});

test('console tracking keeps genuine CORS failures and only classifies matching cancelled navigation requests', async () => {
  const { isWebKitNavigationCancellation } = await import('../helpers/console-errors');
  const event = { text: '/localhost:3305/api/admin/orders?limit=1&page=1 due to access control checks.', at: 1000 };
  const cancelled = { url: 'http://localhost:3305/api/admin/orders?limit=1&page=1', error: 'cancelled', at: 1001 };
  expect(isWebKitNavigationCancellation(event, [cancelled], [950])).toBe(true);
  expect(isWebKitNavigationCancellation(event, [{ ...cancelled, error: 'access control checks failed' }], [950])).toBe(false);
  expect(isWebKitNavigationCancellation(event, [cancelled], [])).toBe(false);
  expect(isWebKitNavigationCancellation(event, [{ ...cancelled, url: 'http://localhost:3305/api/admin/other' }], [950])).toBe(false);
  expect(isWebKitNavigationCancellation(event, [cancelled], [0])).toBe(true);
  expect(isWebKitNavigationCancellation(event, [cancelled], [2001])).toBe(false);
  expect(isWebKitNavigationCancellation(event, [cancelled, { ...cancelled, error: 'CORS policy blocked' }], [950])).toBe(false);
});


test('RSC diagnostics classify only a matching explicitly cancelled prefetch next to navigation', async () => {
  const { isWebKitNavigationCancellation } = await import('../helpers/console-errors');
  const event = { text: 'Failed to fetch RSC payload for http://localhost:3305/product/example. Falling back to browser navigation. TypeError: Load failed', at: 1000 };
  const failure = { url: 'http://localhost:3305/product/example?_rsc=test', error: 'cancelled', at: 999, prefetch: true };
  expect(isWebKitNavigationCancellation(event, [failure], [1008])).toBe(true);
  for (const changed of [
    { ...failure, error: 'net::ERR_CONNECTION_REFUSED' },
    { ...failure, error: 'Load failed' },
    { ...failure, prefetch: false },
    { ...failure, url: 'http://localhost:3305/product/other?_rsc=test' },
    { ...failure, url: 'http://other.test/product/example?_rsc=test' },
    { ...failure, at: 2001 },
  ]) expect(isWebKitNavigationCancellation(event, [changed], [1008])).toBe(false);
  expect(isWebKitNavigationCancellation(event, [], [1008])).toBe(false);
  expect(isWebKitNavigationCancellation(event, [failure], [])).toBe(false);
  expect(isWebKitNavigationCancellation(event, [failure], [2001])).toBe(false);
  expect(isWebKitNavigationCancellation({ ...event, text: event.text.replace('Load failed', 'HTTP 500') }, [failure], [1008])).toBe(false);
  expect(isWebKitNavigationCancellation(event, [failure, { ...failure, error: 'connection refused' }], [1008])).toBe(false);
});
