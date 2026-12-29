import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page, context, baseURL }) => {
  const auth = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(auth.status()).toBe(200);
  const token = (await auth.json()).access_token as string;
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
  await context.addInitScript(token => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    localStorage.setItem('grocery_push_banner_dismissed', String(Date.now()));
  }, token);
});

test('review loading and eligibility failures stay distinct from empty reviews and unqualified buyers, and retry independently', async ({ page, context, consoleErrors }, testInfo) => {
  test.setTimeout(90_000);
  const response = await page.request.get('/api/products?limit=1');
  expect(response.status()).toBe(200);
  const product = (await response.json()).items[0] as { id: number; slug: string };
  const path = `/api/products/${product.id}/reviews`;
  const reviewsUrl = (url: URL) => url.pathname === path;
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    let failList = true;
    let failEligibility = true;
    await context.route(reviewsUrl, async route => {
      if (failList) { await pending; return route.fulfill({ status: 503, json: { detail: 'Отзывы временно недоступны' } }); }
      return route.fulfill({ json: { items: [{ id: 990001, product_id: product.id, user_name: 'Покупатель', rating: 4, text: 'Проверенный отзыв', created_date: '2026-11-28T12:00:00+03:00' }], total: 1, pages: 1, average_rating: 4 } });
    });
    await context.route('**' + path + '/eligibility', route => failEligibility ? route.fulfill({ status: 503, json: { detail: 'Проверка покупки временно недоступна' } }) : route.fulfill({ json: { can_review: true } }));
    await page.goto('/product/' + product.slug, { waitUntil: 'domcontentloaded' });
    const reviews = page.getByRole('main').locator('#reviews');
    await expect(reviews).toHaveCount(1);
    await expect(reviews.getByRole('status')).toContainText('Загрузка отзывов');
    await expect(reviews.getByText(/Пока нет оценок/)).toHaveCount(0);
    release();
    await expect(reviews.getByRole('alert').filter({ hasText: 'Отзывы временно недоступны' })).toBeVisible();
    await expect(reviews.getByRole('alert').filter({ hasText: 'Проверка покупки временно недоступна' })).toBeVisible();
    await expect(reviews.getByText('Отзыв доступен после покупки товара', { exact: true })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`${width}-errors.png`), fullPage: true });
    failList = false;
    await reviews.getByRole('button', { name: 'Повторить загрузку отзывов', exact: true }).click();
    await expect(reviews.getByText('Проверенный отзыв', { exact: true })).toBeVisible();
    await expect(reviews.getByRole('alert')).toHaveCount(1);
    failEligibility = false;
    await reviews.getByRole('button', { name: 'Повторить проверку покупки', exact: true }).click();
    await expect(reviews.getByRole('button', { name: 'Оставить отзыв', exact: true })).toBeVisible();
    await expect(reviews.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`${width}-recovered.png`), fullPage: true });
    await context.unroute(reviewsUrl);
    await context.unroute('**' + path + '/eligibility');
  }
  expect(consoleErrors.errors).toEqual([]);
});

test('review form exposes labels and rating, preserves rejected drafts and retries a failed list after publishing without resubmitting', async ({ page, context, consoleErrors }, testInfo) => {
  test.setTimeout(120_000);
  const response = await page.request.get('/api/products?limit=1');
  expect(response.status()).toBe(200);
  const product = (await response.json()).items[0] as { id: number; slug: string };
  const path = `/api/products/${product.id}/reviews`;
  const reviewsUrl = (url: URL) => url.pathname === path;
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const items = [{ id: 990001, product_id: product.id, user_name: 'Покупатель', rating: 4, text: 'Первый отзыв', created_date: '2026-11-28T12:00:00+03:00' }];
    let postCalls = 0;
    let failPost = true;
    let failList = false;
    await context.route('**' + path + '/eligibility', route => route.fulfill({ json: { can_review: true } }));
    await context.route(reviewsUrl, async route => {
      if (route.request().method() === 'POST') {
        postCalls++;
        if (failPost) return route.fulfill({ status: 503, json: { detail: 'Не удалось сохранить отзыв' } });
        const body = route.request().postDataJSON() as { rating: number; text: string; pros: string; cons: string };
        expect(body).toEqual({ rating: 3, text: 'Мой новый отзыв', pros: 'Достоинства', cons: 'Недостатки' });
        const saved = { id: 990002, product_id: product.id, user_name: 'Покупатель', rating: body.rating, text: body.text, created_date: '2026-11-28T13:00:00+03:00' };
        items.push(saved);
        failList = true;
        return route.fulfill({ status: 201, json: saved });
      }
      if (failList) return route.fulfill({ status: 503, json: { detail: 'Опубликовано, но список недоступен' } });
      return route.fulfill({ json: { items, total: items.length, pages: 1, average_rating: items.reduce((sum, item) => sum + item.rating, 0) / items.length } });
    });
    await page.goto('/product/' + product.slug, { waitUntil: 'domcontentloaded' });
    const reviews = page.getByRole('main').locator('#reviews');
    await expect(reviews).toHaveCount(1);
    await reviews.getByRole('button', { name: 'Оставить отзыв', exact: true }).click();
    const rating = reviews.getByRole('group', { name: 'Оценка товара', exact: true });
    await rating.getByRole('button', { name: 'Оценка 3 из 5', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(rating.getByRole('button', { name: 'Оценка 3 из 5', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const comment = reviews.getByLabel('Комментарий', { exact: false });
    const pros = reviews.getByLabel('Достоинства', { exact: true });
    const cons = reviews.getByLabel('Недостатки', { exact: true });
    await expect(comment).toHaveAttribute('maxlength', '2000');
    await expect(pros).toHaveAttribute('maxlength', '500');
    await expect(cons).toHaveAttribute('maxlength', '500');
    await comment.fill('ab');
    await reviews.getByRole('button', { name: 'Опубликовать отзыв', exact: true }).click();
    await expect(reviews.getByRole('alert')).toContainText('Текст отзыва должен быть не менее 3 символов');
    expect(postCalls).toBe(0);
    await comment.fill('  Мой новый отзыв  ');
    await pros.fill('Достоинства');
    await cons.fill('Недостатки');
    await reviews.getByRole('button', { name: 'Опубликовать отзыв', exact: true }).click();
    await expect(reviews.getByRole('alert')).toContainText('Не удалось сохранить отзыв');
    await expect(comment).toHaveValue('  Мой новый отзыв  ');
    await expect(pros).toHaveValue('Достоинства');
    await expect(cons).toHaveValue('Недостатки');
    await page.screenshot({ path: testInfo.outputPath(`${width}-draft-rejected.png`), fullPage: true });
    failPost = false;
    await reviews.getByRole('button', { name: 'Опубликовать отзыв', exact: true }).click();
    await expect(reviews.getByRole('status')).toContainText('Спасибо! Ваш отзыв опубликован.');
    await expect(reviews.getByRole('alert')).toContainText('Опубликовано, но список недоступен');
    await expect(reviews.getByText('Отзыв доступен после покупки товара', { exact: true })).toHaveCount(0);
    expect(postCalls).toBe(2);
    failList = false;
    await reviews.getByRole('button', { name: 'Повторить загрузку отзывов', exact: true }).click();
    await expect(reviews.getByText('Мой новый отзыв', { exact: true })).toBeVisible();
    await expect(reviews.getByRole('alert')).toHaveCount(0);
    expect(postCalls).toBe(2);
    await page.waitForLoadState('networkidle');
    await page.reload();
    await expect(reviews).toHaveCount(1);
    await expect(reviews.getByText('Мой новый отзыв', { exact: true })).toBeVisible();
    expect(postCalls).toBe(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: testInfo.outputPath(`${width}-published.png`), fullPage: true });
    await context.unroute(reviewsUrl);
    await context.unroute('**' + path + '/eligibility');
  }
  expect(consoleErrors.errors).toEqual([]);
});

test('maximum-length review text, pros and cons remain readable inside customer and admin cards', async ({ page, context, browser, baseURL }, testInfo) => {
  test.setTimeout(90_000);
  const response = await page.request.get('/api/products?limit=1');
  expect(response.status()).toBe(200);
  const product = (await response.json()).items[0] as { id: number; slug: string };
  const long = 'L'.repeat(2000);
  const pros = 'П'.repeat(500);
  const cons = 'Н'.repeat(500);
  const author = 'П'.repeat(98) + ' И.';
  const body = { items: [{ id: 990010, product_id: product.id, user_id: 999, user_name: author, rating: 4, text: long, pros, cons, image_url: null, is_approved: true, created_date: '2026-11-28T12:00:00+03:00' }], total: 1, pages: 1, average_rating: 4 };
  await context.route(url => url.pathname === '/api/products/' + product.id + '/reviews', route => route.fulfill({ json: body }));
  const adminContext = await browser.newContext({ serviceWorkers: 'block' });
  const metrics: { actor: string; width: number; card: { width: number; scroll: number; right: number; authorRight: number }; paragraphs: { width: number; scroll: number; height: number }[] }[] = [];
  try {
    const auth = await adminContext.request.post(new URL('/api/auth/login', baseURL!).href, { data: { login: '+79990000001', password: 'StrongPassword123' } });
    expect(auth.status()).toBe(200);
    const token = (await auth.json()).access_token as string;
    await adminContext.addCookies([{ name: 'admin_access_token', value: token, url: new URL(baseURL!).origin }]);
    await adminContext.addInitScript(token => { sessionStorage.setItem('admin_access_token', token); localStorage.setItem('pobeda_cookie_consent', 'accepted'); }, token);
    await adminContext.route('**/api/admin/reviews*', route => route.fulfill({ json: body }));
    const admin = await adminContext.newPage();
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await admin.setViewportSize({ width, height: 1000 });
      await page.goto('/product/' + product.slug, { waitUntil: 'domcontentloaded' });
      const reviews = page.getByRole('main').locator('#reviews');
      await expect(reviews).toHaveCount(1);
      await expect(reviews.getByText(long, { exact: true })).toBeVisible();
      const customerParagraphs = reviews.locator('p').filter({ hasText: /L{2000}|П{500}|Н{500}/ });
      expect(await customerParagraphs.count()).toBe(3);
      const customerCard = reviews.getByText(long, { exact: true }).locator('..');
      metrics.push({ actor: 'customer', width, card: await customerCard.evaluate((node, author) => ({ width: node.clientWidth, scroll: node.scrollWidth, right: node.getBoundingClientRect().right, authorRight: [...node.querySelectorAll('span')].find(span => span.textContent === author)!.getBoundingClientRect().right }), author), paragraphs: await customerParagraphs.evaluateAll(nodes => nodes.map(node => ({ width: node.clientWidth, scroll: node.scrollWidth, height: node.getBoundingClientRect().height }))) });
      await expect(page.locator('#reviews')).toHaveCount(1);
      await reviews.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath(`${width}-customer-max-text.png`) });
      await admin.goto(new URL('/admin/reviews', baseURL!).href, { waitUntil: 'domcontentloaded' });
      await admin.getByRole('button', { name: 'Одобренные', exact: true }).click();
      const card = admin.getByText(long, { exact: true }).locator('..');
      await expect(card.getByText(long, { exact: true })).toBeVisible();
      const adminParagraphs = card.locator('p').filter({ hasText: /L{2000}|П{500}|Н{500}/ });
      expect(await adminParagraphs.count()).toBe(3);
      metrics.push({ actor: 'admin', width, card: await card.evaluate((node, author) => ({ width: node.clientWidth, scroll: node.scrollWidth, right: node.getBoundingClientRect().right, authorRight: [...node.querySelectorAll('span')].find(span => span.textContent === author)!.getBoundingClientRect().right }), author), paragraphs: await adminParagraphs.evaluateAll(nodes => nodes.map(node => ({ width: node.clientWidth, scroll: node.scrollWidth, height: node.getBoundingClientRect().height }))) });
      await card.scrollIntoViewIfNeeded();
      await admin.screenshot({ path: testInfo.outputPath(`${width}-admin-max-text.png`) });
    }
    await testInfo.attach('review-text-layout', { body: JSON.stringify(metrics, null, 2), contentType: 'application/json' });
    expect(metrics.every(state => state.card.scroll <= state.card.width + 1 && state.card.authorRight <= state.card.right + 1 && state.paragraphs.every(paragraph => paragraph.scroll <= paragraph.width + 1 && paragraph.height > 20)), JSON.stringify(metrics)).toBe(true);
  } finally {
    await adminContext.close();
  }
});

test('a retried hidden review never reports publication or increases the public count', async ({ page, consoleErrors }) => {
  const response = await page.request.get('/api/products?limit=1');
  expect(response.status()).toBe(200);
  const product = (await response.json()).items[0] as { id: number; slug: string };
  const path = '/api/products/' + product.id + '/reviews';
  await page.route('**' + path + '/eligibility', route => route.fulfill({ json: { can_review: true } }));
  await page.route(url => url.pathname === path, route => route.request().method() === 'POST'
    ? route.fulfill({ status: 201, json: { id: 991234, is_approved: false } })
    : route.fulfill({ json: { items: [], total: 0, pages: 0, average_rating: 5 } }));
  await page.goto('/product/' + product.slug);
  const reviews = page.getByRole('main').locator('#reviews');
  await reviews.getByRole('button', { name: 'Написать первый отзыв' }).click();
  await reviews.getByPlaceholder('Расскажите о вкусе, качестве и свежести...').fill('Спелые персики');
  await reviews.getByRole('button', { name: 'Опубликовать отзыв' }).click();
  await expect(reviews.getByRole('status')).toContainText('Отзыв сохранён и скрыт от других покупателей.');
  await expect(reviews).toContainText('Пока нет оценок');
  await expect(reviews).not.toContainText('Ваш отзыв опубликован');
  expect(consoleErrors.errors).toEqual([]);
});
