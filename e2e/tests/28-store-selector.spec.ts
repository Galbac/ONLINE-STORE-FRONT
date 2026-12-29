import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });
const store = (id: number) => ({ id: 91000 + id, name: `Тестовый филиал ${id}`, city: 'Москва', address: `Тестовая улица ${id}`, is_active: true });
const stores = [store(1), store(2)] as const;

test('store selector reserves its size while loading and supports keyboard selection with persistence', async ({ page, context, isMobile }) => {
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  await context.addInitScript(() => { localStorage.setItem('pobeda_cookie_consent', 'accepted'); localStorage.setItem('pwa_dismissed', String(Date.now())); });
  await context.route('**/api/delivery/pickup-points*', async route => { await ready; await route.fulfill({ json: { items: stores, total: 2, limit: 100, offset: 0 } }); });
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  const authLogo = page.locator('header img:visible').first();
  await expect.poll(() => authLogo.evaluate(element => { const image = element as HTMLImageElement; return image.complete && image.naturalWidth > 0; })).toBe(true);
  const trigger = page.locator('header button[aria-busy]:visible');
  await expect(trigger).toBeVisible();
  await expect(trigger).toBeDisabled();
  const before = await trigger.boundingBox();
  release();
  await expect(trigger).toBeEnabled();
  await expect(trigger).toContainText(stores[0].name);
  const after = await trigger.boundingBox();
  expect(after!.width).toBe(before!.width);
  expect(after!.height).toBe(before!.height);
  await trigger.focus();
  await page.keyboard.press('Enter');
  const second = page.getByRole('button', { name: /Тестовый филиал 2 Москва/ });
  await expect(second).toBeVisible();
  const dialog = page.getByRole('dialog', { name: 'Филиалы магазина', exact: true });
  await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe(isMobile ? 'hidden' : '');
  await page.keyboard.press('Shift+Tab'); // wrap to the last store
  await expect(second).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(trigger).toContainText(stores[1].name);
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.style.overflow)).not.toBe('hidden');
  expect((await context.cookies()).find(cookie => cookie.name === 'current_store_id')?.value).toBe(String(stores[1].id));
  await page.reload();
  await expect(trigger).toContainText(stores[1].name);
  await expect(trigger).toBeEnabled();
  await expect.poll(() => authLogo.evaluate(element => { const image = element as HTMLImageElement; return image.complete && image.naturalWidth > 0; })).toBe(true);
  await trigger.click();
  await page.keyboard.press('Escape');
  await expect(second).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('single store remains visible without offering an unavailable selection', async ({ page, context }) => {
  await context.route('**/api/delivery/pickup-points*', route => route.fulfill({ json: { items: [stores[0]], total: 1, limit: 100, offset: 0 } }));
  await page.goto('/login');
  const trigger = page.locator('header button[aria-busy]:visible');
  await expect(trigger).toContainText(stores[0].name);
  await expect(trigger).toHaveAccessibleName(`Информация о магазине — ${stores[0].name}`);
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Информация о магазине' });
  await expect(dialog).toContainText(stores[0].address);
  await expect(dialog.getByRole('button', { name: /Тестовый филиал/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Закрыть' }).click();
  await expect(dialog).toBeHidden();
});
