import { test, expect } from '../helpers/test-base';

test('PWA serves an offline screen without caching personal pages or API responses', async ({ page, context }) => {
  await page.goto('/login?mode=form&next=/');
  await page.getByLabel('Номер телефона', { exact: true }).fill('+79990000003');
  await page.getByLabel('Пароль', { exact: true }).fill('StrongPassword123');
  await page.locator('button[type="submit"]:visible').click();
  await page.waitForURL(url => url.pathname === '/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await expect.poll(() => page.evaluate(async () => Boolean(await caches.match('/offline.html')))).toBe(true);
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.start_url).toBe('/');
  for (const icon of manifest.icons as Array<{ src: string }>) {
    expect((await page.request.get(icon.src)).status()).toBe(200);
  }
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Мой профиль', exact: true })).toBeVisible();
  await context.setOffline(true);
  try {
    await page.goto('/catalog?offline-audit=1');
    await expect(page.getByRole('heading', { name: 'Нет подключения к интернету', exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('offline.png'), fullPage: true });
    expect(await page.evaluate(async () => {
      try { await fetch('/api/profile'); return true; } catch { return false; }
    })).toBe(false);
  } finally {
    await context.setOffline(false);
  }
  await page.getByRole('button', { name: 'Повторить попытку' }).click();
  await expect(page.getByRole('heading', { name: 'Нет подключения к интернету', exact: true })).not.toBeVisible();
  const cachedPaths = await page.evaluate(async () => {
    const paths: string[] = [];
    for (const key of await caches.keys()) {
      for (const request of await (await caches.open(key)).keys()) paths.push(new URL(request.url).pathname);
    }
    return paths;
  });
  expect(cachedPaths.length).toBeGreaterThan(0);
  for (const path of cachedPaths) {
    expect(['/offline.html', '/favicon.svg', '/apple-touch-icon.png', '/icons/icon-192x192.png', '/icons/icon-512x512.png', '/icons/badge-72x72.png']).toContain(path);
  }
});
