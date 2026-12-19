import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const path of ['/cart', '/checkout', '/profile/favorites']) {
  test(path + ' loads one cart, settings and favorites snapshot for the selected store', async ({ customer, consoleErrors }) => {
    const { page } = customer;
    const paths = ['/api/cart', '/api/settings', '/api/favorites'];
    const requests: string[] = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (request.method() === 'GET' && paths.includes(url.pathname) && Number(url.searchParams.get('page') ?? 1) === 1) {
        requests.push(url.pathname);
      }
    });
    await page.goto(path);
    await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(requests.slice().sort()).toEqual(paths.slice().sort());
    await page.reload();
    await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(requests.slice().sort()).toEqual([...paths, ...paths].sort());
    expect(consoleErrors.errors).toEqual([]);
  });
}

test('failed cart load retries in place without losing the selected store', async ({ customer, consoleErrors }) => {
  const { page } = customer;
  let fail = true;
  const calls: string[] = [];
  await page.route(url => url.pathname === '/api/cart', route => {
    calls.push(route.request().headers()['x-store-id'] ?? '');
    return fail ? route.fulfill({ status: 503, json: { detail: 'Временно недоступно' } }) : route.continue();
  });
  await page.goto('/cart');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Не удалось загрузить корзину' })).toBeVisible();
  expect(calls[0]).toMatch(/^[1-9]\d*$/);
  await page.evaluate(() => { document.body.dataset.retry = 'same-tab'; });
  fail = false;
  const retry = main.getByRole('button', { name: 'Повторить попытку', exact: true });
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(main.getByRole('heading', { name: /^Корзина/ }).first()).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-retry', 'same-tab');
  expect(calls).toEqual([calls[0], calls[0]]);
  expect(consoleErrors.errors).toEqual([]);
});
