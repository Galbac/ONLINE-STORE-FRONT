import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('the inbox opens the selected campaign with its picture and keeps the text if the image is gone', async ({ customer, consoleErrors }) => {
  const { page } = customer;
  const campaign = {
    id: 130001, type: 'campaign', title: 'Воскресная ярмарка', message: 'Встречаемся в 11 утра у пекарни.',
    image_url: '/media/banner/fair.webp', is_read: false, created_at: '2026-12-30T09:20:00+03:00',
  };
  const reads: number[] = [];
  let automaticRead = false;
  await page.route('**/api/notifications/read-all', route => {
    automaticRead = true;
    return route.fulfill({ json: { updated_count: 0 } });
  });
  const image = await page.request.get('/favicon-64x64.png');
  expect(image.ok()).toBe(true);
  let missing = false;
  await page.route(url => url.pathname === campaign.image_url, route => missing
    ? route.fulfill({ status: 404, body: '' })
    : route.fulfill({ response: image }));
  await page.route(url => url.pathname === '/api/notifications', route => route.fulfill({
    json: { items: [campaign], total: 1, unread_count: campaign.is_read ? 0 : 1, page: 1, limit: 20, pages: 1 },
  }));
  await page.route('**/api/notifications/*/read', route => {
    reads.push(Number(new URL(route.request().url()).pathname.split('/').at(-2)));
    campaign.is_read = true;
    return route.fulfill({ json: campaign });
  });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/profile/notifications');
  const settings = page.locator('main').getByRole('button', { name: 'Настройки', exact: true });
  await expect(settings).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('heading', { name: campaign.title })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Отметить как прочитанное', exact: true })).toBeVisible();
  expect(automaticRead).toBe(false);
  await settings.click();
  await expect(page.locator('#notification-settings')).toBeVisible();
  await settings.click();
  await expect(page.locator('#notification-settings')).toBeHidden();
  const filter = page.waitForRequest(r => new URL(r.url()).pathname === '/api/notifications' && new URL(r.url()).searchParams.get('type') === 'campaign');
  await page.getByRole('tab', { name: 'От магазина', exact: true }).click();
  await filter;
  await expect(page).toHaveURL(url => url.searchParams.get('filter') === 'campaign');
  await page.reload();
  await expect(page.getByRole('heading', { name: campaign.title })).toBeVisible();
  await expect(page.getByRole('tab', { selected: true, name: 'От магазина' })).toBeInViewport({ ratio: 0.99 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.getByRole('link', { name: 'Открыть сообщение', exact: true }).click();
  await expect(page).toHaveURL(url => url.searchParams.get('notice') === String(campaign.id));
  const card = page.locator('main article');
  await expect(card).toContainText(campaign.message);
  const picture = card.getByRole('img', { name: 'Иллюстрация к сообщению' });
  await expect.poll(() => picture.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  expect(reads).toEqual([campaign.id]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  missing = true;
  const failed = page.waitForResponse(r => new URL(r.url()).pathname === campaign.image_url && r.status() === 404);
  await page.reload();
  await failed;
  await expect(card).toContainText(campaign.message);
  await expect(picture).toHaveCount(0);
  expect(reads).toEqual([campaign.id, campaign.id]);
  expect(consoleErrors.errors).toEqual([]);
});
