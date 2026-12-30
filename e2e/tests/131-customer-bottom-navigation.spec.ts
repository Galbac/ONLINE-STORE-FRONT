import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const [origin, heading, switchTab] of [
  ['/cart', /Корзина/, false],
  ['/cart', /Корзина/, true],
  ['/catalog', /Каталог/, true],
  ['/profile/favorites', /Избранное/, true],
] as const) {
  test(switchTab ? 'a late home response never takes the shopper away from their next tab from ' + origin
    : 'a stalled home transition recovers after one tap from the cart', async ({ customer, consoleErrors }) => {
    const { page } = customer;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(origin);
    const nav = page.getByRole('navigation', { name: 'Мобильная навигация' });
    const profile = nav.getByRole('link', { name: 'Профиль' });
    await expect(profile).toBeVisible();
    await page.waitForLoadState('networkidle');

    let documentRequests = 0;
    let homeRequests = 0;
    page.on('request', request => {
      if (new URL(request.url()).pathname !== '/') return;
      const headers = request.headers();
      if (headers.rsc === '1' && !headers['next-router-prefetch']) homeRequests++;
    });
    page.on('response', response => {
      if (response.request().isNavigationRequest() && response.ok() && new URL(response.url()).pathname === '/') {
        documentRequests++;
      }
    });

    // The request returns 200, but React never receives the end of the page.
    await page.evaluate(() => {
      const original = window.fetch;
      const gate = new Promise<void>(resolve => window.addEventListener('qa-release-page', () => resolve(), { once: true }));
      window.fetch = async function (input, init) {
        const response = await original.call(window, input, init);
        const headers = new Headers(init?.headers);
        if (!response.url || new URL(response.url).pathname !== '/' || headers.get('rsc') !== '1' || headers.has('next-router-prefetch')) return response;
        window.fetch = original;
        const data = await response.arrayBuffer();
        return new Response(new ReadableStream({
          async start(controller) {
            controller.enqueue(new Uint8Array(data, 0, 1));
            await gate;
            controller.enqueue(new Uint8Array(data, 1));
            controller.close();
          },
        }), { headers: response.headers });
      };
    });

    try {
      const home = nav.getByRole('link', { name: 'Главная' });
      await home.click();
      await expect.poll(() => homeRequests).toBe(1);
      if (switchTab) {
        await profile.click();
        await expect(page).toHaveURL(/\/profile$/);
        await expect(page.getByRole('heading', { name: 'Мой профиль', exact: true })).toBeVisible();
      } else {
        await expect(nav.getByRole('status', { name: 'Открываем раздел' })).toBeVisible();
        await expect(page).toHaveURL(url => url.pathname === '/', { timeout: 9000 });
        await expect(page.locator('main[data-store-id]:visible')).toHaveCount(1);
        await expect(page.getByRole('heading', { name: 'Популярные категории' })).toBeVisible();
      }
    } finally {
      await page.evaluate(() => window.dispatchEvent(new Event('qa-release-page')));
    }
    if (switchTab) await page.waitForTimeout(4400);
    await page.waitForLoadState('networkidle');
    if (switchTab) {
      await expect(profile).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { name: 'Мой профиль', exact: true })).toBeVisible();
      await expect(page.locator('main[data-store-id]')).toHaveCount(0);
    } else {
      await expect(page.locator('main[data-store-id]')).toHaveCount(1);
    }
    expect(homeRequests).toBe(1);
    expect(documentRequests).toBe(switchTab ? 0 : 1);
    expect(new URL(page.url()).pathname).toBe(switchTab ? '/profile' : '/');
    await page.goBack({ waitUntil: 'commit' });
    await expect(page).toHaveURL(url => url.pathname === origin);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    expect(consoleErrors.errors).toEqual([]);
  });
}

test('an ordinary home transition preserves the page and back stack', async ({ customer, consoleErrors }) => {
  const { page } = customer;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/cart');
  const nav = page.getByRole('navigation', { name: 'Мобильная навигация' });
  await expect(nav.getByRole('link', { name: 'Профиль' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  const documentLoads: string[] = [];
  page.on('request', request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documentLoads.push(request.url());
  });
  const home = nav.getByRole('link', { name: 'Главная' });
  await home.click();
  await expect(page).toHaveURL(url => url.pathname === '/');
  await expect(home).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Популярные категории' })).toBeVisible();
  await page.goBack({ waitUntil: 'commit' });
  await expect(page).toHaveURL(/\/cart$/);
  await expect(nav.getByRole('link', { name: /Корзина/ })).toHaveAttribute('aria-current', 'page');
  expect(documentLoads).toEqual([]);
  expect(consoleErrors.errors).toEqual([]);
});

test.describe('narrow window with a vertical scrollbar', () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 320, height: 568 } });

  test('buyers can reach the bottom navigation without sideways scrolling', async ({ customer }) => {
    const { page } = customer;
    for (const path of ['/catalog', '/cart', '/profile', '/feedback?history=1']) {
      await page.goto(path);
      const nav = page.getByRole('navigation', { name: 'Мобильная навигация' });
      await expect(nav).toBeVisible();
      await expect(nav.getByRole('link', { name: 'Профиль' })).toBeInViewport({ ratio: 1 });
      await expect.poll(() => page.evaluate(() => {
        const root = document.documentElement;
        return root.scrollWidth - root.clientWidth;
      }), { message: path }).toBeLessThanOrEqual(0);
    }
  });
});
