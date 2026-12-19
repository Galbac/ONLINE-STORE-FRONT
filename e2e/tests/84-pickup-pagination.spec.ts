import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

const stores = Array.from({ length: 121 }, (_, index) => ({
  id: 990000 + index,
  name: `Филиал пагинации ${index}`,
  city: 'Кизляр',
  address: `Контрольная улица, ${index}`,
  is_active: true,
}));
const selectedStore = stores[120]!;

test('all pickup pages load before the saved store is restored and searchable', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  let release!: () => void;
  const secondPageReady = new Promise<void>(resolve => { release = resolve; });
  const offsets: number[] = [];
  await context.addCookies([{ name: 'current_store_id', value: String(selectedStore.id), url: new URL(baseURL!).origin }]);
  await context.addInitScript(store => {
    localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, selectedStore);
  await context.route('**/api/delivery/pickup-points*', async route => {
    const params = new URL(route.request().url()).searchParams;
    const offset = Number(params.get('offset') || 0);
    const limit = Number(params.get('limit') || 50);
    expect(limit).toBeLessThanOrEqual(100);
    offsets.push(offset);
    if (offset > 0) await secondPageReady;
    await route.fulfill({ json: { items: stores.slice(offset, offset + limit), total: stores.length, limit, offset } });
  });
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  const trigger = page.getByTitle('Выбрать филиал магазина', { exact: true }).filter({ visible: true });
  await expect.poll(() => offsets.includes(100)).toBe(true);
  await expect(trigger).toBeDisabled();
  expect((await context.cookies()).find(cookie => cookie.name === 'current_store_id')?.value).toBe(String(selectedStore.id));
  await page.screenshot({ path: testInfo.outputPath('pickup-second-page-loading.png'), fullPage: true });
  release();
  await expect(trigger).toBeEnabled();
  await expect(trigger).toContainText(selectedStore.name);
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Филиалы магазина', exact: true });
  await dialog.getByPlaceholder('Поиск филиала по адресу...').fill(selectedStore.name);
  await expect(dialog.getByRole('button').filter({ has: page.getByText(selectedStore.name, { exact: true }) })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(trigger).toBeEnabled();
  await expect(trigger).toContainText(selectedStore.name);
  expect((await context.cookies()).find(cookie => cookie.name === 'current_store_id')?.value).toBe(String(selectedStore.id));
  expect(consoleErrors.errors).toEqual([]);
});

test('a failed later page preserves the saved store and retry recovers the full list', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  let fail = true;
  let rejected = 0;
  await context.addCookies([{ name: 'current_store_id', value: String(selectedStore.id), url: new URL(baseURL!).origin }]);
  await context.addInitScript(store => {
    localStorage.setItem('grocery_selected_store_branch', JSON.stringify({ state: { selectedStore: store }, version: 0 }));
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  }, selectedStore);
  await context.route('**/api/delivery/pickup-points*', async route => {
    const params = new URL(route.request().url()).searchParams;
    const offset = Number(params.get('offset') || 0);
    const limit = Number(params.get('limit') || 50);
    if (fail && offset > 0) {
      rejected += 1;
      await route.fulfill({ status: 503, json: { detail: 'Контрольный отказ второй страницы' } });
      return;
    }
    await route.fulfill({ json: { items: stores.slice(offset, offset + limit), total: stores.length, limit, offset } });
  });
  await page.goto('/login');
  await expect.poll(() => consoleErrors.errors.length).toBeGreaterThan(0);
  await page.waitForLoadState('networkidle');
  const trigger = page.getByTitle('Выбрать филиал магазина', { exact: true }).filter({ visible: true });
  await expect(trigger).toBeEnabled();
  expect((await context.cookies()).find(cookie => cookie.name === 'current_store_id')?.value).toBe(String(selectedStore.id));
  expect(consoleErrors.errors).toHaveLength(rejected);
  expect(consoleErrors.errors.every(message => message.startsWith('Failed to load pickup points:'))).toBe(true);
  const expectedErrors = [...consoleErrors.errors];
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Филиалы магазина', exact: true });
  await expect(dialog.getByRole('alert')).toContainText('Не удалось загрузить магазины');
  await page.screenshot({ path: testInfo.outputPath('pickup-load-error.png'), fullPage: true });
  fail = false;
  await dialog.getByRole('button', { name: 'Повторить загрузку', exact: true }).click();
  await expect(trigger).toBeEnabled();
  await expect(trigger).toContainText(selectedStore.name);
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.getByPlaceholder('Поиск филиала по адресу...')).toBeFocused();
  await dialog.getByPlaceholder('Поиск филиала по адресу...').fill(selectedStore.name);
  await expect(dialog.getByRole('button').filter({ has: page.getByText(selectedStore.name, { exact: true }) })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('pickup-retry-recovered.png'), fullPage: true });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.setViewportSize({ width: page.viewportSize()!.width > 640 ? 390 : 1440, height: 900 });
  await expect(trigger).toContainText(selectedStore.name);
  await trigger.click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.getByPlaceholder('Поиск филиала по адресу...')).toBeVisible();
  expect(rejected).toBe(1);
  expect(consoleErrors.errors).toEqual(expectedErrors);
});

test('leaving a page cancels pickup loading and a restored page retries the whole list', async ({ context, page, consoleErrors }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const offsets: number[] = [];
  await context.route('**/api/delivery/pickup-points*', async route => {
    const params = new URL(route.request().url()).searchParams;
    const offset = Number(params.get('offset') || 0);
    offsets.push(offset);
    if (offsets.length === 2) await gate;
    await route.fulfill({ json: { items: stores.slice(offset, offset + 100), total: stores.length, limit: 100, offset } });
  });
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => offsets).toEqual([0, 100]);
  try {
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await expect.poll(() => offsets).toEqual([0, 100, 0, 100]);
    const trigger = page.getByTitle('Выбрать филиал магазина', { exact: true }).filter({ visible: true });
    await expect(trigger).toBeEnabled();
    await expect(trigger).toContainText(stores[0]!.name);
  } finally {
    release();
  }
  await page.waitForLoadState('networkidle');
  expect(consoleErrors.errors).toEqual([]);
});

for (const transient of [true, false]) {
  test('store lookup retries a dropped connection once and ' + (transient ? 'recovers' : 'keeps manual retry available'), async ({ context, page, consoleErrors }) => {
    let calls = 0;
    let available = false;
    await context.route('**/api/delivery/pickup-points*', async route => {
      calls++;
      if (calls === 1 || (!transient && !available)) return route.abort('connectionfailed');
      return route.fulfill({ json: { items: [selectedStore, stores[0]], total: 2, limit: 100, offset: 0 } });
    });
    await page.goto('/login');
    const trigger = page.getByTitle('Выбрать филиал магазина', { exact: true }).filter({ visible: true });
    await expect.poll(() => calls).toBe(2);
    await expect(trigger).toBeEnabled();
    if (!transient) {
      await trigger.click();
      const dialog = page.getByRole('dialog', { name: 'Филиалы магазина' });
      await expect(dialog.getByRole('alert')).toContainText('Не удалось загрузить магазины');
      expect(consoleErrors.errors).toHaveLength(1);
      expect(consoleErrors.errors[0]).toContain('Failed to load pickup points:');
      available = true;
      await dialog.getByRole('button', { name: 'Повторить загрузку', exact: true }).click();
      await expect(dialog.getByRole('alert')).toHaveCount(0);
    }
    await expect(trigger).toContainText(selectedStore.name);
    await page.waitForLoadState('networkidle');
    expect(calls).toBe(transient ? 2 : 3);
    expect(consoleErrors.errors).toHaveLength(transient ? 0 : 1);
  });
}
