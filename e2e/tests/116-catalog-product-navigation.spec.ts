import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('scrolling catalog cards loads no product routes until a user follows a link', async ({ customer, consoleErrors, isMobile }) => {
  const { page } = customer;
  const requests: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/product/') && request.headers().rsc === '1') requests.push(path);
  });
  await page.goto('/catalog?sort=name_asc');
  const cards = page.locator('main article:visible').filter({ has: page.locator('a[href^="/product/"]') });
  await expect(cards.first()).toBeVisible();
  expect(await cards.count()).toBeGreaterThan(1);
  await cards.last().scrollIntoViewIfNeeded();
  await page.waitForLoadState('networkidle');
  const link = cards.nth(1).locator('a[href^="/product/"]').last();
  await link.scrollIntoViewIfNeeded();
  const href = await link.getAttribute('href');
  const name = (await link.innerText()).trim();
  expect(name).toBeTruthy();
  expect(requests).toEqual([]);

  if (isMobile) await link.tap();
  else await link.click();
  const title = page.getByRole('main').getByRole('heading', { level: 1 });
  await expect(title).toContainText(name);
  expect(new URL(page.url()).pathname).toBe(href);
  expect(requests).toEqual([href]);
  await page.goBack();
  await expect(cards.nth(1)).toBeVisible();
  await page.goForward();
  await expect(title).toContainText(name);
  await page.reload();
  await expect(title).toContainText(name);
  expect(consoleErrors.errors).toEqual([]);
});

test('guest catalog visit respects the mobile login flow and preserves the sorted destination', async ({ context, page, isMobile, consoleErrors }) => {
  await context.addInitScript(() => localStorage.setItem('pobeda_cookie_consent', 'accepted'));
  const target = '/catalog?sort=name_asc';
  await page.goto(target);
  if (isMobile) {
    expect(new URL(page.url()).pathname).toBe('/login');
    expect(new URL(page.url()).searchParams.get('next')).toBe(target);
    const main = page.getByRole('main');
    await expect(main.getByRole('button', { name: 'Войти', exact: true })).toBeVisible();
    for (const name of ['Регистрация', 'Забыли пароль?']) {
      const link = main.getByRole('link', { name, exact: true });
      await expect(link).toBeVisible();
      expect(new URL((await link.getAttribute('href'))!, page.url()).searchParams.get('next')).toBe(target);
    }
  } else {
    await expect(page.getByRole('main').locator('article:visible').first()).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/catalog');
  }
  expect(consoleErrors.errors).toEqual([]);
});
